import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { backfillTrustEvents, recomputeTrustScores } from '../src/services/trust.js';

const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL;
const sslDisabled = String(process.env.PGSSL || 'require').toLowerCase() === 'disable';

if (!connectionString) {
  console.error('❌ Thiếu DIRECT_URL/DATABASE_URL trong backend/.env');
  process.exit(1);
}

const client = new pg.Client({
  connectionString,
  ssl: sslDisabled ? false : { rejectUnauthorized: false },
  connectionTimeoutMillis: 20_000,
});

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

async function run() {
  await client.connect();
  const info = await client.query('select current_database() as db, current_user as usr');
  console.log(`🔌 ${info.rows[0].db} — ${info.rows[0].usr}`);

  const sql = await fs.readFile(path.join(here, '..', 'db', 'migrate-commitment.sql'), 'utf8');
  console.log('Đang chạy migration mô hình cam kết...');
  await client.query(sql);
  console.log('✅ Đã cập nhật schema + dữ liệu pledge/dự án.');

  console.log('🧮 Đang khởi tạo lại sự kiện tín nhiệm...');
  await client.query('BEGIN');
  const backfilled = await backfillTrustEvents(client);
  const users = await recomputeTrustScores(client);
  await client.query('COMMIT');
  const events = Object.values(backfilled).reduce((sum, value) => sum + value, 0);
  console.log(`✅ Tín nhiệm: ${events} sự kiện, ${users} tài khoản.`);

  const statuses = await client.query(`
    select status, count(*)::int as total
      from projects
     group by status
     order by status
  `);
  console.log(`📁 Dự án theo trạng thái: ${statuses.rows.map((r) => `${r.status}=${r.total}`).join(', ')}`);

  const codes = await client.query(`
    select count(*)::int as total,
           count(project_code)::int as with_code,
           count(distinct project_code)::int as distinct_code
      from projects
  `);
  const codeRow = codes.rows[0];
  console.log(`🔖 project_code: ${codeRow.with_code}/${codeRow.total} dự án có mã, ${codeRow.distinct_code} mã duy nhất.`);

  const duplicates = await client.query(`
    select count(*)::int as total
      from (
        select project_id, backer_id
          from pledges
         group by project_id, backer_id
        having count(*) > 1
      ) x
  `);
  console.log(`🔁 Cặp pledge trùng: ${duplicates.rows[0].total}`);

  const due = await client.query(`
    select count(*)::int as total,
           coalesce(sum(amount), 0)::numeric as amount
      from pledges
     where status = 'payment_due'
  `);
  console.log(`⏳ Cam kết đang chờ thanh toán: ${due.rows[0].total} (${Number(due.rows[0].amount).toLocaleString('vi-VN')}đ)`);

  const payout = await client.query(`
    select count(*)::int as total,
           coalesce(sum(amount), 0)::numeric as amount
      from transactions
     where type = 'payout' and status = 'pending'
  `);
  console.log(`🏦 Yêu cầu giải ngân chờ duyệt: ${payout.rows[0].total} (${Number(payout.rows[0].amount).toLocaleString('vi-VN')}đ)`);

  const expired = await client.query(
    `select count(*)::int as total from projects where status = 'active' and end_date < current_date`,
  );
  if (expired.rows[0].total > 0) {
    console.log(
      `⚠️  ${expired.rows[0].total} dự án đang gây quỹ đã hết hạn — scheduler sẽ tự chốt trong 15 phút (hoặc chạy ngay bằng API/lifecycle).`,
    );
  }
}

run()
  .then(() => {
    console.log('✅ Migration hoàn tất.');
  })
  .catch((err) => {
    console.error('❌ Migration thất bại:', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await client.end().catch(() => {});
  });
