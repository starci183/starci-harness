import type { JobsErrorCode } from "./errors.ts"
import type { QueueErrorCode } from "./queue/index.ts"

/** One text for every code of the package, so the compiler misses a new one. */
export type JobsTexts = Readonly<Record<`errors.${JobsErrorCode | QueueErrorCode}`, string>>

/** The Vietnamese texts. */
const vi: JobsTexts = {
    "errors.JOBS_FENCED_OUT": "Tác vụ {{jobId}} đã được worker khác tiếp nhận; worker này dừng lại.",
    "errors.JOBS_RUN_KEY_INVALID": "Không tạo được khóa chạy cho tác vụ {{jobId}} ở bước {{step}}.",
    "errors.JOBS_PAYLOAD_REFUSED": "Dữ liệu của tác vụ {{job}} không hợp lệ.",
    "errors.JOBS_EFFECT_UNDECLARED": "Tác vụ {{job}} không khai báo việc bên ngoài {{effect}}.",
    "errors.JOBS_PROCESSOR_DUPLICATE": "Tác vụ {{job}} của hàng đợi {{queue}} có hai bộ xử lý.",
    "errors.JOBS_CONFIG_INVALID": "Thiết lập {{key}} của tác vụ không hợp lệ: {{value}}.",
    "errors.JOBS_SCOPE_MISSING": "Lệnh ghi này chỉ chạy được bên trong một tác vụ đang được giữ.",
    "errors.JOBS_FENCE_PARALLEL": "Hai lượt ghi của cùng một tác vụ chạy cùng lúc, nên lượt sau bị từ chối.",
    "errors.JOBS_CONFIG_SCHEMA_NAME": "Tên {{schema}}.{{name}} không phải tên hợp lệ trong cơ sở dữ liệu.",
    "errors.JOBS_CONFIG_SCHEMA_OUTDATED": "Cơ sở dữ liệu thiếu migration mà phiên bản tác vụ này cần: {{migration}}.",
    "errors.JOBS_CONFIG_SCHEMA_TOO_NEW": "Cơ sở dữ liệu mới hơn phiên bản tác vụ đang chạy.",
    "errors.JOBS_EFFECT_KEY_INVALID": "Khóa của việc bên ngoài không hợp lệ: {{key}}.",
    "errors.JOBS_EFFECT_CONFIRM_MISSING": "Việc bên ngoài {{key}} thiếu cách đọc lại để biết nó đã xảy ra chưa.",
    "errors.JOBS_EFFECT_OUTCOME_UNKNOWN": "Chưa biết việc bên ngoài {{key}} đã xảy ra chưa; cần một người quyết định.",
    "errors.JOBS_CONFIG_SEALING_KEY": "Thiếu khóa niêm phong kết quả bí mật, hoặc khóa không hợp lệ.",
    "errors.JOBS_CONFIG_CLOSED_JOBS": "Ứng dụng chưa khai báo cách báo cho nhân viên về các tác vụ bị đóng, nên chưa đóng tác vụ nào.",
    "errors.JOBS_DECLARATION_DUPLICATE": "Tác vụ {{job}} của hàng đợi {{queue}} được khai báo hai lần với người theo dõi khác nhau.",
    "errors.JOBS_FOLLOW_REFUSED": "Bạn không có quyền theo dõi các tác vụ này.",
    "errors.JOBS_FOLLOW_INVALID": "Mỗi lần chỉ theo dõi được từ 1 đến {{most}} chuỗi tác vụ, mỗi chuỗi phải có mã hợp lệ.",
    "errors.JOBS_RETRY_OUTCOME_INVALID": "Hãy cho biết việc này đã được thực hiện hay chưa rồi thử lại.",
    "errors.JOBS_NOT_NOW": "Chưa có chỗ để chạy tác vụ ({{reason}}); tác vụ sẽ tự chạy lại sau.",
    "errors.JOBS_NOT_NOW_REFUSED": "Tác vụ xin chờ ({{reason}}) sau khi đã bắt đầu việc bên ngoài {{key}}, nên lần chạy này vẫn được tính.",
    "errors.QUEUE_NOT_PERSISTED": "Redis chưa ghi các tác vụ vừa giao vào tệp append-only kịp thời; relay sẽ hỏi lại.",
    "errors.QUEUE_JOB_LOST": "Redis không còn giữ tác vụ {{jobId}} vừa thêm vì đã khởi động lại; dòng outbox của nó sẽ được gửi lại.",
    "errors.QUEUE_BROKER_SILENT": "Redis không trả lời kịp thời; các dòng outbox vẫn chờ và sẽ được gửi lại.",
    "errors.QUEUE_MALFORMED_MESSAGE": "Thông điệp đã lưu của hàng đợi {{queue}} không hợp lệ.",
    "errors.QUEUE_NAME_INVALID": "Tên hàng đợi {{queue}} không hợp lệ: tên không được trống, không quá 200 ký tự và không chứa dấu hai chấm.",
    "errors.QUEUE_CORRELATION_INVALID": "Mã tương quan của thông điệp hàng đợi không hợp lệ.",
    "errors.QUEUE_DEDUPE_KEY_INVALID": "Tên tác vụ hoặc khóa chống trùng của hàng đợi {{queue}} không hợp lệ.",
}

/** The English texts. */
const en: JobsTexts = {
    "errors.JOBS_FENCED_OUT": "Job {{jobId}} is owned by a newer worker; this worker stops.",
    "errors.JOBS_RUN_KEY_INVALID": "No run key can be made for job {{jobId}} at step {{step}}.",
    "errors.JOBS_PAYLOAD_REFUSED": "The payload of job {{job}} is not valid.",
    "errors.JOBS_EFFECT_UNDECLARED": "Job {{job}} does not declare the outside effect {{effect}}.",
    "errors.JOBS_PROCESSOR_DUPLICATE": "Job {{job}} of queue {{queue}} has two processors.",
    "errors.JOBS_CONFIG_INVALID": "The jobs setting {{key}} is not valid: {{value}}.",
    "errors.JOBS_SCOPE_MISSING": "This write runs only inside a job that is being held.",
    "errors.JOBS_FENCE_PARALLEL": "Two writes of the same job ran at the same time, so the later one was refused.",
    "errors.JOBS_CONFIG_SCHEMA_NAME": "{{schema}}.{{name}} is no valid database name.",
    "errors.JOBS_CONFIG_SCHEMA_OUTDATED": "The database lacks the migration this version of the jobs needs: {{migration}}.",
    "errors.JOBS_CONFIG_SCHEMA_TOO_NEW": "The database is newer than the version of the jobs that runs.",
    "errors.JOBS_EFFECT_KEY_INVALID": "The key of an outside effect is not valid: {{key}}.",
    "errors.JOBS_EFFECT_CONFIRM_MISSING": "The outside effect {{key}} has no read that tells whether it happened.",
    "errors.JOBS_EFFECT_OUTCOME_UNKNOWN": "Nobody knows yet whether the outside effect {{key}} happened; a person has to decide.",
    "errors.JOBS_CONFIG_SEALING_KEY": "The key that seals a secret result is missing or malformed.",
    "errors.JOBS_CONFIG_CLOSED_JOBS": "The app has not said how its staff hear of the closed jobs, so none was closed.",
    "errors.JOBS_DECLARATION_DUPLICATE": "Job {{job}} of queue {{queue}} is declared twice, with different followers.",
    "errors.JOBS_FOLLOW_REFUSED": "You may not follow these jobs.",
    "errors.JOBS_FOLLOW_INVALID": "From 1 to {{most}} chains of jobs can be followed at once, each with a valid id.",
    "errors.JOBS_RETRY_OUTCOME_INVALID": "Say whether the action was carried out or not, then try again.",
    "errors.JOBS_NOT_NOW": "There is no room for the job yet ({{reason}}); it runs again by itself.",
    "errors.JOBS_NOT_NOW_REFUSED": "The job asked to wait ({{reason}}) after it had begun the outside act {{key}}, so this start counts.",
    "errors.QUEUE_NOT_PERSISTED": "Redis did not write the jobs it was handed to its append-only file in time; the relay asks for them again.",
    "errors.QUEUE_JOB_LOST": "Redis no longer holds job {{jobId}} it was handed because it restarted; its outbox row is relayed again.",
    "errors.QUEUE_BROKER_SILENT": "Redis did not answer in time; the outbox rows stay waiting and are handed over again.",
    "errors.QUEUE_MALFORMED_MESSAGE": "The stored message of queue {{queue}} is malformed.",
    "errors.QUEUE_NAME_INVALID": "{{queue}} is no name for a queue: it must not be empty, be longer than 200 characters or hold a colon.",
    "errors.QUEUE_CORRELATION_INVALID": "The queue message correlation id is invalid.",
    "errors.QUEUE_DEDUPE_KEY_INVALID": "The job name or the once key of queue {{queue}} is not valid.",
}

/** What people read for each code of the package, for the message catalog of an app. */
export const JOBS_MESSAGES: { readonly vi: JobsTexts; readonly en: JobsTexts } = { vi, en }
