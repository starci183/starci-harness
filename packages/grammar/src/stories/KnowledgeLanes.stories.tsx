import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { KnowledgeLanes, type KnowledgeCluster, type KnowledgeKind, type KnowledgeLanesItem, type KnowledgeLanesProps, type KnowledgeLink } from '../core/ext/graph/index.js';
import '../core/ext/graph/styles.css';

/**
 * KNOWLEDGE LANES (0.64.14). A learning roadmap as a grid: one ROW per cluster (the parts of a course, in the order given), one COLUMN per learning step
 * (`stepsOf`: 0 with no prerequisite, else one past its highest prerequisite), every concept a chip in its cell. A concept with a lesson `number` is a
 * ready one: a soft success chip led by its number in the round 20 IconTile, first in its cell; the rest are muted, led by their kind's glyph (a
 * concept a filled dot, a pattern a ring), and a lesson not written yet is `disabled` (it selects and shows `soon`, it never opens). Point at, focus or
 * tap a chip: the rest dim, its prerequisites and the concepts it unlocks are edged and joined to it by curved arrows (the graphs' open V), measured
 * from the page. Click or Enter selects it; Escape or a click on an empty spot clears. The sticky card under the grid tells the concept and opens a
 * ready lesson. The toggle above shows only the lessons. Under 480px each cluster is a section listing its concepts by step, with no arrows.
 */
const meta: Meta = { title: 'Navigation & Data/Knowledge lanes (0.64.14)', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

/** The words an app passes, in its own language. */
const WORDS: KnowledgeLanesProps['words'] = {
  cluster: 'Nhóm',
  step: (step) => `Bậc ${String(step)}`,
  count: (ready, total) => `${String(ready)} / ${String(total)}`,
  requires: 'Học trước',
  unlocks: 'Mở ra',
  none: 'Không cần',
  open: 'Vào bài',
  soon: 'Sắp có',
  hint: 'Rê chuột hoặc chạm một khái niệm để xem bài học trước, bài mở ra và vào bài.',
  readyOnly: 'Chỉ bài có sẵn',
  all: 'Tất cả',
};

const KIND_LABELS = { concept: 'Khái niệm', pattern: 'Mẫu thiết kế' } as const;

/** One concept of the catalog, as the app stores it: id, name, cluster, kind, what to learn first, its lesson number (0: not written yet), one sentence. */
type Row = readonly [string, string, string, KnowledgeKind, readonly string[], number, string];

/** The Essentials catalog: 10 clusters and 92 concepts, 10 of them with a lesson. */
const CLUSTERS: KnowledgeCluster[] = [
  { id: 'foundations', name: 'Nền tảng' },
  { id: 'data', name: 'Dữ liệu' },
  { id: 'consistency', name: 'Nhất quán và transaction' },
  { id: 'communication', name: 'Giao tiếp giữa service' },
  { id: 'reliability', name: 'Độ tin cậy' },
  { id: 'scaling', name: 'Scale' },
  { id: 'caching', name: 'Cache' },
  { id: 'observability', name: 'Quan sát hệ thống' },
  { id: 'security', name: 'Bảo mật' },
  { id: 'delivery', name: 'Deploy và thay đổi an toàn' },
];

const ROWS: readonly Row[] = [
  ['request-lifecycle', 'Request lifecycle', 'foundations', 'concept', [], 1, 'Biết một request đi qua những ô nào (DNS, service, database) thì mới biết nó có thể hỏng ở đâu.'],
  ['data-modeling', 'Data modeling', 'data', 'concept', ['request-lifecycle'], 2, 'Chọn bảng, khoá và quan hệ sao cho dữ liệu không mâu thuẫn và câu hỏi nghiệp vụ trả lời được.'],
  ['transaction-acid', 'Transaction (ACID)', 'consistency', 'concept', ['data-modeling'], 3, 'Gói nhiều câu ghi thành một khối, hoặc xong hết hoặc không có gì, để không còn đơn nào ghi dở.'],
  ['timeout', 'Timeout', 'reliability', 'concept', ['request-lifecycle'], 4, 'Đặt giới hạn chờ cho mỗi lời gọi để một service chậm không giữ chân cả hệ thống.'],
  ['retry', 'Retry with backoff', 'reliability', 'pattern', ['timeout'], 5, 'Thử lại lỗi tạm thời mà không đổ thêm tải lên service đang yếu.'],
  ['idempotency-key', 'Idempotency key', 'reliability', 'pattern', ['retry', 'transaction-acid'], 6, 'Cho client gửi lại cùng một yêu cầu bao nhiêu lần cũng chỉ tạo đúng một kết quả, ví dụ chỉ trừ tiền một lần.'],
  ['service-boundary', 'Microservices & database per service', 'communication', 'concept', ['request-lifecycle', 'data-modeling', 'transaction-acid'], 7, 'Tách hệ thống theo nghiệp vụ để mỗi team tự deploy, đổi lại là không còn một transaction chung cho cả đơn hàng.'],
  ['saga', 'Saga', 'consistency', 'pattern', ['service-boundary', 'transaction-acid', 'idempotency-key'], 8, 'Chia một nghiệp vụ trải qua nhiều service thành chuỗi bước nhỏ, mỗi bước có bước bù, để hỏng giữa chừng vẫn đưa hệ thống về trạng thái đúng.'],
  ['race-condition', 'Race condition (lost update)', 'consistency', 'concept', ['transaction-acid'], 9, 'Hai request cùng đọc rồi cùng ghi thì một lần ghi biến mất, ví dụ hai người cùng mua được món hàng cuối.'],
  ['atomic-update', 'Atomic conditional update', 'consistency', 'pattern', ['race-condition'], 10, 'Gộp bước kiểm và bước ghi vào một câu lệnh, như UPDATE ... WHERE stock > 0, để tồn kho không bao giờ âm.'],
  ['index', 'Index', 'data', 'concept', ['data-modeling'], 0, 'Cho database nhảy thẳng tới dòng cần tìm thay vì đọc cả bảng.'],
  ['cache-aside', 'Cache-aside', 'caching', 'pattern', ['data-modeling'], 0, 'Đọc từ cache trước, trượt thì đọc database rồi nạp vào cache, để đường đọc nóng không đè lên database.'],
  ['cache-invalidation', 'Cache invalidation & TTL', 'caching', 'concept', ['cache-aside'], 0, 'Quyết định khi nào bản sao trong cache hết đúng, để không bán hàng theo giá cũ.'],
  ['message-queue', 'Message queue', 'communication', 'concept', ['service-boundary'], 0, 'Cho service gửi việc rồi đi tiếp, service kia xử lý sau, để một bên chậm không kéo bên kia chậm theo.'],
  ['dual-write', 'Dual write', 'communication', 'concept', ['transaction-acid', 'message-queue'], 0, 'Gọi tên cái lỗi kinh điển khi ghi database rồi mới gửi message, chết ở giữa là hai bên lệch nhau.'],
  ['transactional-outbox', 'Transactional outbox', 'communication', 'pattern', ['dual-write'], 0, 'Ghi message vào bảng outbox trong cùng transaction với dữ liệu, rồi một relay gửi đi sau, để không bao giờ mất tin.'],
  ['delivery-semantics', 'At-least-once delivery', 'communication', 'concept', ['message-queue', 'retry'], 0, 'Chấp nhận rằng message có thể tới hai lần, vì chỉ có cách đó mới không mất message.'],
  ['idempotent-consumer', 'Idempotent consumer (inbox)', 'communication', 'pattern', ['delivery-semantics', 'idempotency-key'], 0, 'Ghi lại message đã xử lý để cùng một event tới nhiều lần vẫn chỉ cộng điểm một lần.'],
  ['isolation-level', 'Isolation level', 'consistency', 'concept', ['race-condition'], 0, 'Chọn mức hai transaction chạy song song được thấy nhau tới đâu, đổi lấy tốc độ.'],
  ['pessimistic-locking', 'Pessimistic locking', 'consistency', 'pattern', ['isolation-level'], 0, 'Khoá dòng trước khi sửa để request khác phải chờ, hợp khi tranh chấp cao.'],
  ['optimistic-locking', 'Optimistic locking', 'consistency', 'pattern', ['race-condition'], 0, 'Không khoá, ghi kèm số version và từ chối nếu ai đó đã sửa trước, hợp khi tranh chấp thấp.'],
  ['query-plan', 'Query plan', 'data', 'concept', ['index'], 0, 'Đọc EXPLAIN để biết database thật sự tìm dòng bằng cách nào, thay vì đoán vì sao query chậm.'],
  ['n-plus-one', 'N+1 query', 'data', 'concept', ['query-plan'], 0, 'Phát hiện vòng lặp gọi database từng dòng một, thứ làm trang chạy nhanh lúc dev và sập lúc có thật nhiều dữ liệu.'],
  ['connection-pool', 'Connection pool', 'data', 'concept', ['request-lifecycle', 'timeout'], 0, 'Dùng lại một số kết nối database cố định để không mở kết nối mới cho mỗi request và không làm cạn database.'],
  ['pagination', 'Cursor pagination', 'data', 'pattern', ['index'], 0, 'Phân trang theo vị trí cuối của trang trước để trang 10.000 vẫn nhanh và không lặp dòng.'],
  ['latency-percentiles', 'Latency, throughput & p99', 'foundations', 'concept', ['request-lifecycle'], 0, 'Đo nhanh chậm bằng phân vị chứ không bằng trung bình, vì khách khó chịu nằm ở cái đuôi p99.'],
  ['structured-logging', 'Structured logging', 'observability', 'concept', ['request-lifecycle'], 0, 'Ghi log thành từng field có tên và gắn correlation id, để tìm được đúng một request giữa hàng triệu dòng.'],
  ['metrics', 'Metrics', 'observability', 'concept', ['latency-percentiles'], 0, 'Đếm và đo hệ thống liên tục để biết nó đang khoẻ hay yếu trước khi khách báo.'],
  ['distributed-tracing', 'Distributed tracing', 'observability', 'concept', ['structured-logging', 'service-boundary'], 0, 'Nối các bước của một request qua nhiều service thành một dòng thời gian, để thấy nó chậm ở đâu.'],
  ['slo-error-budget', 'SLO & error budget', 'observability', 'concept', ['metrics'], 0, 'Chốt bằng số thế nào là đủ tốt, để biết lúc nào được ra tính năng mới và lúc nào phải dừng lại sửa.'],
  ['alerting', 'Symptom-based alerting', 'observability', 'concept', ['slo-error-budget'], 0, 'Chỉ gọi người trực khi khách thật sự bị ảnh hưởng, để cảnh báo không thành tiếng ồn.'],
  ['stateless-service', 'Stateless service', 'scaling', 'concept', ['request-lifecycle'], 0, 'Không giữ trạng thái của người dùng trong bộ nhớ service, để request nào tới máy nào cũng được.'],
  ['horizontal-scaling', 'Vertical vs horizontal scaling', 'scaling', 'pattern', ['stateless-service', 'latency-percentiles'], 0, 'Chọn giữa mua máy to hơn và thêm nhiều máy, và biết mỗi cách chạm trần ở đâu.'],
  ['load-balancer', 'Load balancer', 'scaling', 'concept', ['horizontal-scaling'], 0, 'Chia request đều cho nhiều máy và bỏ qua máy đang hỏng.'],
  ['health-check', 'Health check (liveness / readiness)', 'reliability', 'concept', ['load-balancer'], 0, 'Cho load balancer và orchestrator biết máy nào nhận request được, máy nào cần khởi động lại.'],
  ['graceful-shutdown', 'Graceful shutdown', 'reliability', 'concept', ['health-check'], 0, 'Khi tắt một máy, xử lý nốt request đang chạy thay vì cắt ngang chúng.'],
  ['autoscaling', 'Autoscaling', 'scaling', 'concept', ['load-balancer', 'metrics'], 0, 'Tự thêm bớt máy theo tải để đỡ được giờ cao điểm mà không trả tiền cho máy ngồi không.'],
  ['circuit-breaker', 'Circuit breaker', 'reliability', 'pattern', ['retry'], 0, 'Ngừng gọi một service đang chết trong một lúc, để lỗi của nó không kéo sập service gọi.'],
  ['bulkhead', 'Bulkhead', 'reliability', 'pattern', ['connection-pool', 'circuit-breaker'], 0, 'Chia tài nguyên (pool, thread) theo từng phụ thuộc, để một phụ thuộc chậm không ăn hết tài nguyên của cả service.'],
  ['rest-api-design', 'API design (REST)', 'communication', 'concept', ['request-lifecycle'], 0, 'Đặt resource, method và mã lỗi sao cho client gọi đúng mà không phải đoán.'],
  ['api-gateway', 'API gateway', 'communication', 'pattern', ['rest-api-design', 'service-boundary'], 0, 'Đặt một cửa vào chung trước các service để xác thực, giới hạn và định tuyến ở một chỗ.'],
  ['rate-limiting', 'Rate limiting', 'reliability', 'pattern', ['api-gateway'], 0, 'Giới hạn số request của mỗi client trong một khoảng thời gian, để một client không làm sập hệ thống của mọi người.'],
  ['backpressure', 'Backpressure & load shedding', 'reliability', 'concept', ['rate-limiting', 'message-queue'], 0, 'Khi quá tải thì báo bên gửi chậm lại hoặc chủ động từ chối, thay vì để hàng đợi phình ra rồi chết hết.'],
  ['dead-letter-queue', 'Dead letter queue', 'communication', 'pattern', ['delivery-semantics'], 0, 'Đưa message xử lý mãi không được sang một hàng riêng, để nó không chặn cả hàng đợi.'],
  ['pub-sub', 'Pub/sub & events', 'communication', 'concept', ['message-queue'], 0, 'Phát một event cho nhiều service cùng nghe, để bên phát không cần biết ai đang nghe.'],
  ['background-job', 'Background job', 'communication', 'pattern', ['message-queue'], 0, 'Đẩy việc nặng như gửi mail, xuất báo cáo ra worker chạy nền, để request trả lời ngay.'],
  ['replication', 'Replication & read replica', 'scaling', 'concept', ['data-modeling'], 0, 'Chép dữ liệu sang nhiều máy để đọc được nhiều hơn và mất một máy không mất dữ liệu.'],
  ['replication-lag', 'Replication lag', 'consistency', 'concept', ['replication'], 0, 'Hiểu vì sao vừa ghi xong đọc lại không thấy, khi đọc từ replica còn chạy sau primary.'],
  ['consistency-models', 'Strong vs eventual consistency', 'consistency', 'pattern', ['replication-lag'], 0, 'Chọn chỗ nào phải luôn thấy dữ liệu mới nhất, chỗ nào chấp nhận trễ vài giây để đổi lấy tốc độ và độ sẵn sàng.'],
  ['failover', 'Failover', 'reliability', 'concept', ['replication', 'health-check'], 0, 'Khi máy chính chết, đưa máy dự phòng lên thay mà không mất dữ liệu đã xác nhận với khách.'],
  ['partitioning', 'Sharding (partitioning)', 'scaling', 'concept', ['index', 'horizontal-scaling'], 0, 'Chia dữ liệu ra nhiều máy theo một shard key khi một máy không chứa hoặc không ghi kịp nữa.'],
  ['consistent-hashing', 'Consistent hashing', 'scaling', 'pattern', ['partitioning'], 0, 'Thêm bớt máy mà chỉ phải dời một phần nhỏ key, thay vì xáo trộn gần hết.'],
  ['hot-key', 'Hot key / hot partition', 'scaling', 'concept', ['partitioning'], 0, 'Nhận ra khi một key hay một shard gánh gần hết tải, và tách nó ra trước khi máy đó gục.'],
  ['distributed-id', 'Distributed ID generation', 'scaling', 'concept', ['partitioning'], 0, 'Sinh ID không trùng và vẫn sắp được theo thời gian khi không còn một database đếm tăng dần.'],
  ['cache-stampede', 'Cache stampede', 'caching', 'concept', ['cache-invalidation'], 0, 'Chặn cảnh một key nóng hết hạn và hàng nghìn request cùng lao xuống database nạp lại.'],
  ['cache-penetration', 'Cache penetration', 'caching', 'concept', ['cache-aside'], 0, 'Chặn request hỏi key không tồn tại, thứ luôn trượt cache và luôn đánh xuống database.'],
  ['cache-eviction', 'Eviction policy (LRU)', 'caching', 'concept', ['cache-aside'], 0, 'Chọn key nào bị đẩy ra khi cache đầy, để giữ lại đúng phần dữ liệu đang nóng.'],
  ['write-through', 'Write-through vs write-behind', 'caching', 'pattern', ['cache-invalidation'], 0, 'Chọn ghi cache cùng lúc với database hay ghi cache trước rồi đẩy xuống sau, đổi độ an toàn lấy tốc độ ghi.'],
  ['distributed-cache', 'Distributed cache', 'caching', 'concept', ['cache-aside', 'consistent-hashing'], 0, 'Chia cache ra nhiều node để chứa nhiều hơn và mất một node không làm cả hệ thống đọc thẳng xuống database.'],
  ['http-caching', 'HTTP caching', 'caching', 'concept', ['rest-api-design', 'cache-invalidation'], 0, 'Để trình duyệt và proxy giữ lại response bằng header, để request lặp lại không tới server.'],
  ['cdn', 'CDN', 'caching', 'concept', ['http-caching'], 0, 'Đặt bản sao nội dung tĩnh ở gần người dùng để trang tải nhanh và server gốc không gánh hết lưu lượng.'],
  ['event-log', 'Event log (Kafka)', 'communication', 'concept', ['pub-sub', 'partitioning'], 0, 'Lưu event thành một log chỉ ghi thêm, để nhiều consumer đọc theo nhịp riêng và đọc lại được từ đầu.'],
  ['message-ordering', 'Message ordering & partition key', 'communication', 'concept', ['event-log'], 0, 'Giữ đúng thứ tự event của cùng một đối tượng, để \"huỷ đơn\" không bao giờ tới trước \"tạo đơn\".'],
  ['cdc', 'Change data capture (CDC)', 'communication', 'pattern', ['transactional-outbox', 'event-log'], 0, 'Đọc thẳng log thay đổi của database để phát event, không phải sửa code ghi ở mọi chỗ.'],
  ['event-sourcing', 'Event sourcing', 'data', 'pattern', ['event-log'], 0, 'Lưu chuỗi sự kiện đã xảy ra thay vì chỉ lưu trạng thái cuối, để dựng lại và kiểm toán được mọi thay đổi.'],
  ['cqrs', 'CQRS', 'data', 'pattern', ['pub-sub', 'replication-lag'], 0, 'Tách mô hình ghi và mô hình đọc, để màn hình đọc nặng có dữ liệu dựng sẵn mà không làm chậm đường ghi.'],
  ['fan-out', 'Fan-out on write vs on read', 'scaling', 'pattern', ['pub-sub', 'cache-aside'], 0, 'Chọn dựng sẵn feed cho từng người lúc có bài mới hay ghép feed lúc người đó mở app.'],
  ['two-phase-commit', 'Two-phase commit (2PC)', 'consistency', 'pattern', ['saga'], 0, 'Hiểu vì sao commit nguyên tử trên nhiều database bằng một coordinator đúng nhưng chậm và dễ kẹt, nên Saga thường thắng.'],
  ['distributed-lock', 'Distributed lock', 'consistency', 'pattern', ['pessimistic-locking', 'timeout'], 0, 'Bảo đảm chỉ một máy làm một việc tại một thời điểm, kể cả khi máy giữ khoá treo giữa chừng.'],
  ['quorum', 'Quorum', 'consistency', 'concept', ['replication', 'consistency-models'], 0, 'Đọc và ghi trên đủ số bản sao để luôn có ít nhất một bản sao thấy lần ghi mới nhất.'],
  ['leader-election', 'Leader election & consensus', 'consistency', 'concept', ['quorum', 'failover'], 0, 'Để một nhóm máy thống nhất ai là leader, kể cả khi mạng chia đôi, để không có hai máy cùng tưởng mình là chủ.'],
  ['clock-ordering', 'Clock skew & last-write-wins', 'consistency', 'concept', ['replication', 'consistency-models'], 0, 'Hiểu vì sao không thể dùng giờ của từng máy để biết lần ghi nào đến sau, và có gì thay thế.'],
  ['cap-pacelc', 'CAP / PACELC', 'consistency', 'pattern', ['consistency-models', 'quorum'], 0, 'Khi mạng bị chia cắt phải chọn giữa trả lời đúng và trả lời được; lúc bình thường thì chọn giữa đúng và nhanh.'],
  ['multi-region', 'Multi-region & disaster recovery', 'reliability', 'pattern', ['failover', 'consistency-models'], 0, 'Chạy ở nhiều vùng để mất cả một data center vẫn phục vụ được, đổi lấy chi phí và độ trễ đồng bộ.'],
  ['authn-authz', 'Authentication vs authorization', 'security', 'concept', ['request-lifecycle'], 0, 'Tách câu hỏi \"bạn là ai\" khỏi câu hỏi \"bạn được làm gì\", vì nhầm hai câu này là lỗ hổng phổ biến nhất.'],
  ['session-vs-token', 'Session vs JWT', 'security', 'pattern', ['authn-authz', 'stateless-service'], 0, 'Chọn giữ phiên đăng nhập ở server hay trong token, và biết cách thu hồi khi token đã phát ra.'],
  ['oauth-oidc', 'OAuth 2.0 / OIDC', 'security', 'concept', ['session-vs-token'], 0, 'Cho người dùng đăng nhập bằng tài khoản bên khác và cấp quyền cho app thứ ba mà không đưa mật khẩu.'],
  ['access-control', 'Access control (RBAC) & IDOR', 'security', 'concept', ['authn-authz'], 0, 'Kiểm quyền trên từng đối tượng ở server, để đổi id trên URL không xem được đơn của người khác.'],
  ['input-validation', 'Injection & input validation', 'security', 'concept', ['request-lifecycle'], 0, 'Không bao giờ ghép dữ liệu người dùng thẳng vào câu lệnh, để một ô nhập không xoá được cả bảng.'],
  ['secrets-management', 'Secrets management', 'security', 'concept', ['request-lifecycle'], 0, 'Giữ key và mật khẩu ngoài code và ngoài log, xoay vòng được khi lộ.'],
  ['encryption', 'Encryption in transit & at rest', 'security', 'concept', ['request-lifecycle'], 0, 'Mã hoá dữ liệu trên đường truyền và trên đĩa, để nghe lén hay mất ổ cứng không lộ dữ liệu khách.'],
  ['request-signing', 'Request signing (HMAC)', 'security', 'pattern', ['authn-authz'], 0, 'Ký nội dung request bằng khoá bí mật để bên nhận biết chắc nó không bị sửa và không bị gửi lại.'],
  ['webhook', 'Webhook', 'communication', 'pattern', ['request-signing', 'retry', 'idempotency-key'], 0, 'Nhận báo kết quả từ hệ thống bên ngoài (cổng thanh toán, vận chuyển) một cách an toàn dù nó gửi lại nhiều lần.'],
  ['realtime-push', 'WebSocket / SSE', 'communication', 'concept', ['pub-sub', 'load-balancer'], 0, 'Đẩy cập nhật xuống client ngay khi có, thay vì để client hỏi liên tục.'],
  ['search-index', 'Search index', 'data', 'concept', ['index', 'cdc'], 0, 'Tìm theo chữ và xếp hạng kết quả, việc mà LIKE \'%...%\' trên database chính không làm nổi.'],
  ['object-storage', 'Object storage', 'data', 'concept', ['cdn'], 0, 'Lưu file lớn như ảnh, video ngoài database, cho client tải lên và tải về thẳng mà không đi qua service.'],
  ['back-of-envelope', 'Back-of-the-envelope estimation', 'foundations', 'concept', ['latency-percentiles', 'horizontal-scaling'], 0, 'Nhân chia vài con số QPS, dung lượng, băng thông để biết thiết kế có cần tới cache hay sharding chưa.'],
  ['service-discovery', 'Service discovery', 'communication', 'concept', ['service-boundary', 'load-balancer'], 0, 'Để service tìm được địa chỉ của nhau khi máy được thêm, bớt và đổi IP liên tục.'],
  ['sql-vs-nosql', 'SQL vs NoSQL', 'data', 'pattern', ['data-modeling', 'partitioning', 'consistency-models'], 0, 'Chọn loại database theo cách dữ liệu được đọc ghi và mức nhất quán cần có, chứ không theo trào lưu.'],
  ['zero-downtime-deploy', 'Rolling, blue-green & canary deploy', 'delivery', 'pattern', ['load-balancer', 'health-check', 'graceful-shutdown'], 0, 'Ra bản mới mà khách không thấy gián đoạn, và quay lại bản cũ nhanh khi bản mới hỏng.'],
  ['schema-migration', 'Backward-compatible migration', 'delivery', 'pattern', ['zero-downtime-deploy', 'data-modeling'], 0, 'Đổi schema theo nhiều bước mở rộng rồi thu gọn, để bản cũ và bản mới cùng chạy được trong lúc deploy.'],
  ['feature-flag', 'Feature flag', 'delivery', 'pattern', ['zero-downtime-deploy'], 0, 'Tách việc deploy code khỏi việc bật tính năng, để tắt một tính năng hỏng mà không cần deploy lại.'],
];

const ITEMS: KnowledgeLanesItem[] = ROWS.map(([id, name, clusterId, kind, , number, description]) =>
  number === 0 ? { id, name, kind, clusterId, weight: 1, description, disabled: true } : { id, name, kind, clusterId, weight: 1, description, number },
);

/** The `requires` edges: each one reads "learn `from` before `to`". */
const LINKS: KnowledgeLink[] = ROWS.flatMap(([id, , , , requires]) => requires.map((from) => ({ from, to: id, directed: true as const })));

const opened = (id: string): void => {
  Object.assign(window, { lanesOpened: id });
};

/** The whole catalog: 10 rows, 9 steps. Point at "Transaction (ACID)" to see what it needs and what it opens; click a lesson, then "Vào bài". */
export const Roadmap: Story = {
  render: () => <KnowledgeLanes label="Lộ trình Essentials" clusters={CLUSTERS} items={ITEMS} links={LINKS} words={WORDS} kindLabels={KIND_LABELS} onOpen={opened} />,
};

/**
 * The app jumps here from another tab: `selectedId` selects that concept and scrolls its chip into view; the reader's own picks come back through
 * `onSelect`. The buttons stand in for the other tab.
 */
export const Controlled: Story = {
  render: function Render() {
    const [asked, setAsked] = useState<string>('saga');
    const [picked, setPicked] = useState<string | undefined>('saga');
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', gap: 8 }}>
          {['saga', 'idempotency-key', 'service-boundary'].map((id) => (
            <button key={id} type="button" onClick={() => setAsked(id)}>
              {id}
            </button>
          ))}
          <span>onSelect: {picked ?? '—'}</span>
        </div>
        <KnowledgeLanes label="Lộ trình Essentials" clusters={CLUSTERS} items={ITEMS} links={LINKS} words={WORDS} kindLabels={KIND_LABELS} onOpen={opened} selectedId={asked} onSelect={setPicked} />
      </div>
    );
  },
};

/** A small course: three clusters, a cycle in its links (drawn, never looping the steps) and a link to an unknown id (ignored). */
export const Small: Story = {
  render: () => (
    <KnowledgeLanes
      label="Lộ trình nhỏ"
      clusters={CLUSTERS.slice(0, 3)}
      items={ITEMS.filter((item) => ['foundations', 'data', 'consistency'].includes(item.clusterId))}
      links={[...LINKS, { from: 'transaction-acid', to: 'data-modeling' }, { from: 'missing', to: 'saga' }]}
      words={WORDS}
      kindLabels={KIND_LABELS}
      onOpen={opened}
    />
  ),
};

/** While the catalog is fetched: bones in the grid's shape, no text. */
export const Loading: Story = {
  render: () => <KnowledgeLanes label="Đang tải lộ trình" clusters={CLUSTERS} items={ITEMS} links={LINKS} words={WORDS} isLoading />,
};

/** No concept yet: the app's empty words. */
export const Empty: Story = {
  render: () => <KnowledgeLanes label="Lộ trình trống" clusters={CLUSTERS} items={[]} links={[]} words={WORDS} emptyLabel="Chưa có khái niệm nào" />,
};
