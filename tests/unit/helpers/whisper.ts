/* Kết quả verbose_json như whisper-server v1.7.6: text của đoạn giữ khoảng trắng đầu, words là từng token.
   Mốc thời gian rơi giữa chữ "kế": token "k" cuối đoạn đầu, token "ế" (không có khoảng trắng) mở đầu đoạn sau. */
export const SPLIT_SEGMENTS = [
  { id: 0, start: 0, end: 2.4, text: ' Xin chào mọi người, hôm nay chúng ta hợp về k',
    words: [' Xin', ' chào', ' mọi', ' người', ',', ' hôm', ' nay', ' chúng', ' ta', ' hợp', ' về', ' k'].map(word => ({ word })) },
  { id: 1, start: 2.4, end: 4, text: 'ế hoạch quý 4.', words: ['ế', ' ho', 'ạch', ' quý', ' 4', '.'].map(word => ({ word })) },
];
export const SPLIT_JOINED = 'Xin chào mọi người, hôm nay chúng ta hợp về kế hoạch quý 4.';
