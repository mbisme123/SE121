import { readFileSync, writeFileSync } from 'node:fs';

const hard = process.argv[2] === 'hard';
if (process.argv.length > (hard ? 3 : 2)) throw new Error('Use no arguments or pass hard.');
const suffix = hard ? '-hard' : '';
const phase = 'measure' + suffix;
const result = new URL('./results/' + phase + '.jsonl', import.meta.url);
const rows = readFileSync(result, 'utf8').trim().split('\n').map(JSON.parse);
const cases = hard ? ['equal-prices', 'similar-banners', 'deleted-with-noise', 'bad-price-with-noise']
  : ['class', 'tag', 'layout', 'label', 'banners', 'distractor', 'business', 'deleted'];
const deletedCase = hard ? 'deleted-with-noise' : 'deleted';
const businessCase = hard ? 'bad-price-with-noise' : 'business';
const expectedRows = cases.length * 5;
const arms = ['A', 'B', 'C', 'D'];
const keys = new Set(rows.map(row => row.scenario + ':' + row.repeat));
if (rows.length !== expectedRows || keys.size !== expectedRows || rows.some(row => row.phase !== phase ||
  !cases.includes(row.scenario) || !Number.isInteger(row.repeat) || row.repeat < 1 || row.repeat > 5)) {
  throw new Error('The report requires one measurement for each of the ' + expectedRows + ' case/repeat combinations.');
}
const ratio = (count, total) => count + '/' + total;
const count = (rows, outcome) => rows.filter(row => row.outcome === outcome).length;
const number = (value) => value.toFixed(1).replace('.', ',');
const names = {
  class: 'Đổi class', tag: 'Đổi thẻ', layout: 'Đổi bố cục', label: 'Đổi nhãn',
  banners: 'Hai banner', distractor: 'Giá gây nhiễu', business: 'Sai giá', deleted: 'Xóa đích',
  'equal-prices': 'Nhiều sản phẩm cùng giá', 'similar-banners': 'Banner gần giống nhau',
  'deleted-with-noise': 'Xóa đích có nhiễu', 'bad-price-with-noise': 'Sai giá có nhiễu',
};
const summary = (arm, source = rows) => {
  const all = source.map(row => ({ ...row.outcomes.find(item => item.arm === arm), scenario: row.scenario }));
  const observations = ['A', 'B'].includes(arm) ? all.filter((sample, index) =>
    all.findIndex(other => other.scenario === sample.scenario) === index) : all;
  const present = observations.filter(sample => sample.scenario !== deletedCase);
  const absent = observations.length - present.length;
  const times = all.map(sample => sample.ms).sort((a, b) => a - b);
  const half = Math.floor(times.length / 2);
  const median = times.length % 2 ? times[half] : (times[half - 1] + times[half]) / 2;
  const correct = count(observations, 'correct');
  const wrong = count(observations, 'wrong');
  const failed = count(observations, 'error');
  const falsePassCount = observations.filter(sample => sample.falsePass).length;
  return {
    correct, present: present.length, wrong, total: observations.length,
    correctRefusal: ratio(count(observations, 'correct_refusal'), absent),
    extraRefusal: ratio(count(observations, 'extra_refusal'), present.length),
    failure: ratio(failed, observations.length),
    falsePass: ratio(falsePassCount, wrong), falsePassCount,
    business: ratio(observations.filter(sample => sample.businessFail).length,
      observations.filter(sample => sample.scenario === businessCase).length),
    median, latency: number(median) + ' [' + number(times[0]) + '–' + number(times.at(-1)) + '] (' + times.length + ')',
  };
};

const all = Object.fromEntries(arms.map(arm => [arm, summary(arm)]));
const models = [...new Set(rows.map(row => row.model))].join(', ');
const failures = Object.entries(rows.reduce((acc, row) => {
  if (row.llmError) {
    const key = row.transport ?? row.llmError;
    acc[key] = (acc[key] ?? 0) + 1;
  }
  return acc;
}, {})).map(([key, value]) => key + ' ' + ratio(value, rows.length)).join(', ');
const tokens = rows.map(row => row.tokens).filter(Number.isSafeInteger);
const pilot = hard ? [] : readFileSync(new URL('./results/pilot.jsonl', import.meta.url), 'utf8').trim().split('\n').map(JSON.parse);
const resumed = rows.filter(row => row.resumed === true);
const initial = rows.filter(row => row.resumed !== true);
const slots = new Set(rows.map(row => row.slot));
const lostSlots = Array.from({ length: Math.max(...slots) - Math.min(...slots) + 1 },
  (_, index) => index + Math.min(...slots)).filter(slot => !slots.has(slot));
const compare = (first, second) => {
  const fraction = item => item.correct / item.present;
  const a = fraction(all[first]), b = fraction(all[second]);
  return first + ' tìm đúng ' + (a > b ? 'thường xuyên hơn ' : a < b ? 'ít hơn ' : 'ngang ') + second + ' trong bộ fixture này.';
};

const labels = { correct: 'chọn đúng', wrong: 'chọn sai', correct_refusal: 'từ chối đúng',
  extra_refusal: 'từ chối thừa', error: 'lỗi' };
const paired = new Map();
const blockedWrong = rows.filter(({ outcomes }) =>
  outcomes[2].outcome === 'wrong' && ['correct_refusal', 'extra_refusal'].includes(outcomes[3].outcome)).length;
const blockedCorrect = rows.filter(({ outcomes }) =>
  outcomes[2].outcome === 'correct' && outcomes[3].outcome === 'extra_refusal').length;
for (const row of rows) {
  const c = row.outcomes.find(item => item.arm === 'C');
  const d = row.outcomes.find(item => item.arm === 'D');
  if (c.outcome === d.outcome) continue;
  const key = labels[c.outcome] + ' → ' + labels[d.outcome] + (d.error ? ' (' + d.error + ')' : '');
  paired.set(key, (paired.get(key) ?? 0) + 1);
}
const detail = cases.flatMap(id => arms.map(arm => {
  const sample = rows.filter(row => row.scenario === id);
  const stats = summary(arm, sample);
  const outcomes = sample.slice(0, ['A', 'B'].includes(arm) ? 1 : 5).map(row => row.outcomes.find(item => item.arm === arm));
  const status = Object.keys(labels).filter(key => count(outcomes, key))
    .map(key => labels[key] + ' ' + ratio(count(outcomes, key), outcomes.length)).join(', ');
  return '| ' + names[id] + ' | ' + arm + ' | ' + status + ' | ' + stats.falsePass +
    ' | ' + stats.business + ' | ' + stats.latency + ' |';
}));

const markdown = [
  '# So sánh bốn phương án self-healing' + (hard ? ' · Vòng ca khó' : ''),
  '',
  hard ? 'Benchmark dùng bốn fixture Chromium theo [giao thức vòng ca khó](../self-healing/benchmark/PROTOCOL-hard.md).'
    : 'Benchmark dùng tám fixture Chromium theo [giao thức đã chốt](../self-healing/benchmark/PROTOCOL.md).',
  'A dùng locator gốc. B dùng luật cố định. C dùng lựa chọn của LLM. D dùng cùng lựa chọn với C rồi kiểm tra bằng validator hiện tại.',
  'C và D dùng chung dữ liệu và phản hồi. B và LLM đều nhận dấu vân tay trước mutation.',
  'C vẫn kiểm tra định dạng JSON và ID ứng viên hợp lệ. D áp dụng thêm validator của FORME. Benchmark dùng chung bộ trích ứng viên, nên phần so sánh C với D đo tác động của bước validator sau khi LLM trả lời.',
  '',
  '- Model ' + models + '. Pilot ' + pilot.length + ' lượt, đo chính ' + rows.length + ' lượt. Không thử lại lỗi API.',
  '- Lỗi API ' + (failures || '0/' + rows.length) + '.',
  '- API báo ' + tokens.reduce((sum, value) => sum + value, 0) + ' token trên ' + ratio(tokens.length, rows.length) + ' lượt đo. Mỗi lượt chỉ tính một lần cho C/D.',
  ...(hard && resumed.length && initial.length ? [
    '- Phép đo bị ngắt theo yêu cầu người dùng và tiếp tục ở phiên khác. Giữ nguyên ' + initial.length +
      ' kết quả đầu, ghi thêm ' + resumed.length + ' kết quả còn thiếu. ' + lostSlots.length +
      ' slot đã giữ chỗ không có kết quả (' + lostSlots.join(', ') + '), vẫn tính vào ngân sách, không đưa vào bảng và không có thống kê token.',
    '- Độ trễ có thể khác giữa hai phiên. Median của C theo thứ tự là ' + number(summary('C', initial).median) +
      ' ms và ' + number(summary('C', resumed).median) + ' ms. Hai phiên có cùng các kịch bản nhưng số lượt của từng kịch bản khác nhau, nên không thể dùng hai median này để kết luận phiên nào nhanh hơn.',
  ] : []),
  '',
  '## Tổng hợp',
  '',
  '| Cách | Tìm đúng / còn đích | Chọn sai / tổng | Từ chối đúng / mất đích | Từ chối thừa / còn đích | Lỗi API / tổng | Đạt giả / chọn sai | BUSINESS_FAIL / ca sai giá | ms median [min–max] (lượt) |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ...arms.map(arm => {
    const s = all[arm];
    return '| ' + [arm, ratio(s.correct, s.present), ratio(s.wrong, s.total), s.correctRefusal,
      s.extraRefusal, s.failure, s.falsePass, s.business, s.latency].join(' | ') + ' |';
  }),
  '',
  'A và B cho kết quả tất định. Tỷ lệ dùng một quan sát mỗi kịch bản. Thời gian dùng tất cả lần lặp. Ô 0/0 biểu thị chỉ số không có mẫu phù hợp.',
  'Cả ' + (hard ? 'bốn' : 'tám') + ' kịch bản đều làm locator gốc mất hiệu lực theo thiết kế. Kết quả của A chỉ phản ánh nhóm lỗi được đưa vào benchmark.',
  '',
  '![Tỷ lệ tìm đúng và chọn sai](./self-healing-comparison' + suffix + '.svg)',
  '',
  '## Theo kịch bản',
  '',
  '| Kịch bản | Cách | Kết quả | Đạt giả / chọn sai | BUSINESS_FAIL / ca sai giá | ms median [min–max] (lượt) |',
  '| --- | --- | --- | --- | --- | --- |',
  ...detail,
  '',
  '### Lỗi API và token theo kịch bản',
  '',
  '| Kịch bản | Lỗi API / lượt | Tổng token | Lượt có thống kê token |',
  '| --- | --- | --- | --- |',
  ...cases.map(id => {
    const sample = rows.filter(row => row.scenario === id);
    const usage = sample.map(row => row.tokens).filter(Number.isSafeInteger);
    return '| ' + [names[id], ratio(sample.filter(row => row.llmError).length, sample.length),
      usage.reduce((sum, value) => sum + value, 0), ratio(usage.length, sample.length)].join(' | ') + ' |';
  }),
  '',
  '## Nhận xét',
  '',
  compare('B', 'D') + ' ' + compare('C', 'D'),
  'Luật cố định xử lý được ' + ratio(all.B.correct, all.B.present) + ' kịch bản còn đích với median ' +
    number(all.B.median) + (hard ? ' ms. C có median ' : ' ms. Phần tăng tỷ lệ định vị của C đi kèm median ') + number(all.C.median) + ' ms.',
  all.C.wrong === 0 && all.D.wrong === 0
    ? 'Trong mẫu này, C và D đều không chọn sai. Bộ đo chưa quan sát được ca validator ngăn một lần chọn sai.'
    : 'Số lần chọn sai của C và D lần lượt là ' + ratio(all.C.wrong, all.C.total) + ' và ' + ratio(all.D.wrong, all.D.total) + '.',
  paired.size ? 'So sánh cặp C → D, chỉ liệt kê kết quả thay đổi. ' +
    [...paired].map(([key, value]) => key + ' ' + ratio(value, rows.length)).join(', ') + '.'
    : 'Validator không làm thay đổi nhóm kết quả của C trong ' + rows.length + ' lượt đo.',
  ...(hard ? [
    'Trong ' + rows.length + ' lượt ghép cặp, D chặn ' + blockedWrong + ' lựa chọn sai và ' +
      blockedCorrect + ' lựa chọn đúng của C. C chọn sai ' + all.C.wrong + ' lượt và chọn đúng ' + all.C.correct + ' lượt.',
    'Đạt giả tính trên toàn bộ quan sát của mỗi phương án: ' + arms.map(arm => arm + ' ' +
      ratio(all[arm].falsePassCount, all[arm].total)).join(', ') + '.',
    'Đối chứng offline dùng quyết định giả buộc chọn sai ở ca mất đích. Assertion giá của C vẫn đạt, còn D từ chối với SCOPE_MISMATCH. Kết quả đối chứng nằm ngoài bảng đo thật.',
  ] : []),
  'Ca giá sai có kết quả BUSINESS_FAIL lần lượt là ' + arms.map(arm => arm + ' ' + all[arm].business).join(', ') +
    '. Kết quả này cần cả thao tác định vị đúng và assertion nghiệp vụ.',
  'Ở ca giá sai, D từ chối trước khi chạy assertion ở ' +
    summary('D', rows.filter(row => row.scenario === businessCase)).extraRefusal + ' lượt.',
  '',
  'Fixture nhỏ, dùng một trình duyệt, một model và một bộ ngưỡng cố định. Độ trễ API phụ thuộc hạ tầng và tải dịch vụ. Các vòng lặp LLM dùng lại cùng ' + (hard ? 'bốn' : 'tám') + ' fixture, nên bảng không suy ra ý nghĩa thống kê hoặc khả năng áp dụng cho mọi giao diện.',
  '',
  hard ? 'Dữ liệu gốc nằm trong [measure-hard.jsonl](../self-healing/benchmark/results/measure-hard.jsonl). Tạo lại bảng và hình bằng `npm run benchmark:self-healing:report -- hard`.'
    : 'Dữ liệu gốc nằm trong [measure.jsonl](../self-healing/benchmark/results/measure.jsonl) và [pilot.jsonl](../self-healing/benchmark/results/pilot.jsonl). Tạo lại bảng và hình bằng `npm run benchmark:self-healing:report`.',
  '',
].join('\n');

const svg = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 880 365" role="img">',
  '<title>Tỷ lệ tìm đúng và chọn sai theo phương án</title>',
  '<rect width="880" height="365" fill="white"/>',
  '<g font-family="Segoe UI, sans-serif" fill="#172334">',
  '<text x="32" y="39" font-size="23" font-weight="600">Tìm đúng và chọn sai theo phương án</text>',
  '<text x="130" y="79" font-size="16">Tìm đúng / ca còn đích</text>',
  '<text x="495" y="79" font-size="16">Chọn sai / tổng số ca</text>',
];
for (const [index, arm] of arms.entries()) {
  const stats = all[arm];
  const y = 101 + index * 56;
  svg.push('<text x="50" y="' + (y + 18) + '" font-size="18">' + arm + '</text>');
  for (const [x, numerator, denominator, color] of [[130, stats.correct, stats.present, '#176c63'], [495, stats.wrong, stats.total, '#b54430']]) {
    svg.push('<rect x="' + x + '" y="' + y + '" width="250" height="24" rx="3" fill="#e9edf0"/>',
      '<rect x="' + x + '" y="' + y + '" width="' + 250 * numerator / denominator + '" height="24" rx="3" fill="' + color + '"/>',
      '<text x="' + (x + 262) + '" y="' + (y + 17) + '" font-size="15">' + ratio(numerator, denominator) + '</text>');
  }
}
svg.push('<text x="32" y="345" font-size="14">A và B tính một lần mỗi fixture. C và D đo năm lượt mỗi fixture.</text>', '</g></svg>');
writeFileSync(new URL('../../docs/self-healing-comparison' + suffix + '.md', import.meta.url), markdown);
writeFileSync(new URL('../../docs/self-healing-comparison' + suffix + '.svg', import.meta.url), svg.join('\n') + '\n');
