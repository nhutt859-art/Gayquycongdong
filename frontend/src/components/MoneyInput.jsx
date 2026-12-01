import { useEffect, useLayoutEffect, useRef, useState } from 'react';

function digitsOf(value) {
  return String(value ?? '')
    .replace(/\D/g, '')
    .replace(/^0+(?=\d)/, '');
}

function groupDigits(digits) {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Ô nhập tiền hiển thị dấu phân cách nghìn ngay khi gõ (VD: 200.000).
 * `onChange` nhận chuỗi chỉ gồm chữ số để backend/validation dùng trực tiếp.
 */
export default function MoneyInput({
  value = '',
  onChange,
  onFocus,
  className = 'input',
  placeholder = '0',
  disabled = false,
  maxDigits = 15,
  ...rest
}) {
  const inputRef = useRef(null);
  const caretDigits = useRef(null);
  const digits = digitsOf(value);
  const [text, setText] = useState(() => groupDigits(digits));

  // Đồng bộ khi giá trị bên ngoài đổi (nút chọn nhanh, reset form…).
  useEffect(() => {
    setText((current) => (digitsOf(current) === digits ? current : groupDigits(digits)));
  }, [digits]);

  // Giữ con trỏ ở đúng vị trí chữ số sau khi thêm dấu chấm.
  useLayoutEffect(() => {
    if (caretDigits.current == null || !inputRef.current) return;
    const target = caretDigits.current;
    caretDigits.current = null;
    const el = inputRef.current;
    if (document.activeElement !== el) return;
    let pos = 0;
    let seen = 0;
    while (pos < el.value.length && seen < target) {
      if (/\d/.test(el.value[pos])) seen += 1;
      pos += 1;
    }
    el.setSelectionRange(pos, pos);
  }, [text]);

  const handleChange = (event) => {
    const raw = event.target.value;
    const caret = event.target.selectionStart ?? raw.length;
    const digitsBeforeCaret = raw.slice(0, caret).replace(/\D/g, '').length;
    const nextDigits = digitsOf(raw).slice(0, maxDigits);
    caretDigits.current = Math.min(digitsBeforeCaret, nextDigits.length);
    setText(groupDigits(nextDigits));
    if (nextDigits !== digits) onChange?.(nextDigits);
  };

  // Chọn sẵn toàn bộ số khi focus để gõ số mới là thay thế, không cộng dồn
  // vào giá trị mặc định (VD: ô đang có 200.000 rồi gõ 2.000.000).
  const handleFocus = (event) => {
    event.target.select();
    onFocus?.(event);
  };

  return (
    <input
      {...rest}
      ref={inputRef}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      className={className}
      placeholder={placeholder}
      value={text}
      disabled={disabled}
      onFocus={handleFocus}
      onChange={handleChange}
    />
  );
}
