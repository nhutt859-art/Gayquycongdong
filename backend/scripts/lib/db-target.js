const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** Hostname của chuỗi kết nối, hoặc null nếu không đọc được URL. */
export function databaseHost(connectionString) {
  try {
    return new URL(connectionString).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function isLocalDatabase(connectionString) {
  const host = databaseHost(connectionString);
  return host !== null && LOCAL_HOSTS.has(host);
}

/**
 * Chặn script ghi/xoá dữ liệu chạy nhầm vào database remote.
 * Mặc định chỉ cho phép localhost/127.0.0.1/::1; muốn chạy remote phải
 * thêm --force hoặc đặt ALLOW_REMOTE_DB_SETUP=true.
 */
export function assertSafeDatabaseTarget(connectionString, scriptName) {
  if (isLocalDatabase(connectionString)) return;

  const forced =
    process.argv.includes('--force') ||
    ['1', 'true', 'yes'].includes(String(process.env.ALLOW_REMOTE_DB_SETUP || '').toLowerCase());

  if (forced) {
    console.warn(
      `\n⚠️  ${scriptName}: đang chạy trên database remote (${databaseHost(connectionString) || 'không rõ host'}) ` +
        'vì có --force/ALLOW_REMOTE_DB_SETUP.\n',
    );
    return;
  }

  console.error(
    `\n❌ ${scriptName} từ chối chạy trên database remote: ${databaseHost(connectionString) || '(không đọc được URL)'}`,
  );
  console.error('   Script này có thể xoá hoặc ghi đè dữ liệu. Mặc định chỉ cho phép localhost/127.0.0.1.');
  console.error('   Nếu chắc chắn muốn chạy trên database remote, thêm --force hoặc đặt ALLOW_REMOTE_DB_SETUP=true.');
  console.error('   Kiểm tra lại DATABASE_URL và DIRECT_URL trong backend/.env.\n');
  process.exit(1);
}
