import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';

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
  onKeyDown,
  onDoubleClick,
  className = 'input',
  placeholder = '0',
  disabled = false,
  maxDigits = 15,
  ...rest
}) {
  const inputRef = useRef(null);
  const caretDigits = useRef(null);
  const selectAllOnMouseUp = useRef(false);
  const replaceOnNextInput = useRef(false);
  const [revision, bumpRevision] = useReducer((n) => n + 1, 0);
  const digits = digitsOf(value);
  const lastEmitted = useRef(digits);
  const [text, setText] = useState(() => groupDigits(digits));

  // Đồng bộ khi giá trị bên ngoài đổi (nút chọn nhanh, reset form…).
  useEffect(() => {
    setText((current) => (digitsOf(current) === digits ? current : groupDigits(digits)));
    // Giá trị đổi từ bên ngoài (không phải do người dùng gõ trong ô): chọn lại
    // toàn bộ để lần gõ tiếp theo thay số, không nối vào số mới.
    if (digits !== lastEmitted.current) {
      lastEmitted.current = digits;
      if (inputRef.current && document.activeElement === inputRef.current) {
        inputRef.current.select();
        replaceOnNextInput.current = true;
      }
    }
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
  }, [text, revision]);

  const handleChange = (event) => {
    replaceOnNextInput.current = false;
    const el = event.target;
    const raw = el.value;
    const caret = el.selectionStart ?? raw.length;
    const digitsBeforeCaret = raw.slice(0, caret).replace(/\D/g, '').length;
    const nextDigits = digitsOf(raw).slice(0, maxDigits);
    const nextText = groupDigits(nextDigits);
    caretDigits.current = Math.min(digitsBeforeCaret, nextDigits.length);
    setText(nextText);

    if (nextDigits !== digits) {
      lastEmitted.current = nextDigits;
      onChange?.(nextDigits);
      return;
    }

    // Trường hợp xóa dấu chấm / dán lại đúng số cũ: DOM có thể lệch định dạng
    // trong khi state không đổi, nên ép DOM về đúng chuỗi và giữ con trỏ.
    if (el.value !== nextText) el.value = nextText;
    bumpRevision();
  };

  // Chặn ký tự không phải số khi gõ tay (dấu chấm, chữ, khoảng trắng…).
  // Vẫn cho dán vì dữ liệu dán sẽ được lọc và định dạng lại ở handleChange.
  const handleBeforeInput = (event) => {
    const el = event.currentTarget;
    const data = event.data;
    if (!data) return;
    const inputType = event.nativeEvent?.inputType || '';
    const isPaste = inputType === 'insertFromPaste' || inputType === 'insertFromDrop';
    if (isPaste || data.length > 1) {
      replaceOnNextInput.current = false;
      return;
    }
    if (/\D/.test(data)) {
      event.preventDefault();
      return;
    }

    // Trình duyệt có thể thu gọn vùng chọn ngay sau khi focus. Khi người dùng
    // gõ chữ số đầu tiên, thay toàn bộ số cũ thay vì chèn vào giữa.
    if (replaceOnNextInput.current && el.selectionStart === el.selectionEnd && digitsOf(el.value)) {
      event.preventDefault();
      replaceOnNextInput.current = false;
      const nextText = groupDigits(digitsOf(data).slice(0, maxDigits));
      caretDigits.current = nextText.replace(/\D/g, '').length;
      setText(nextText);
      lastEmitted.current = nextText.replace(/\D/g, '');
      onChange?.(lastEmitted.current);
      el.value = nextText;
      el.setSelectionRange(nextText.length, nextText.length);
      bumpRevision();
      return;
    }
    replaceOnNextInput.current = false;
  };

  // Chọn sẵn toàn bộ số khi focus để gõ số mới là thay thế, không cộng dồn
  // vào giá trị mặc định (VD: ô đang có 200.000 rồi gõ 2.000.000).
  const handleFocus = (event) => {
    selectAllOnMouseUp.current = true;
    replaceOnNextInput.current = true;
    event.target.select();
    onFocus?.(event);
  };

  // Một số trình duyệt thu gọn vùng chọn ngay khi nhả chuột; giữ nguyên
  // vùng chọn của lần focus đầu. Lần bấm thứ hai vẫn đặt con trỏ bình thường.
  const handleMouseDown = (event) => {
    if (document.activeElement === event.currentTarget) {
      selectAllOnMouseUp.current = false;
      replaceOnNextInput.current = false;
    }
  };

  const handleMouseUp = (event) => {
    if (selectAllOnMouseUp.current) {
      event.preventDefault();
      selectAllOnMouseUp.current = false;
    }
  };

  // Người dùng chủ động di chuyển con trỏ thì không thay thế toàn bộ số nữa.
  const handleKeyDown = (event) => {
    if (event.key.startsWith('Arrow') || event.key === 'Home' || event.key === 'End') {
      replaceOnNextInput.current = false;
    }
    onKeyDown?.(event);
  };

  // Nháy đúp để chọn toàn bộ số (tránh chỉ chọn một cụm chữ số).
  const handleDoubleClick = (event) => {
    event.preventDefault();
    event.currentTarget.select();
    replaceOnNextInput.current = true;
    selectAllOnMouseUp.current = false;
    onDoubleClick?.(event);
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
      onBeforeInput={handleBeforeInput}
      onFocus={handleFocus}
      onKeyDown={handleKeyDown}
      onDoubleClick={handleDoubleClick}
      onMouseDown={handleMouseDown}
      onMouseUp={handleMouseUp}
      onChange={handleChange}
    />
  );
}
