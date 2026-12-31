/** The `@starci/test-world/fakes` entry: the fakes framework, the shared fakes and the contract types a repo-specific fake needs. */

export type {
    FailureSpec,
    FakeBridge,
    FakeClient,
    FakeDefinition,
    FakeInstance,
    FakeStartContext,
    RecordedRequest,
    WebhookDelivery,
} from "./framework/contracts"
export type { FakesHostStarted, StartedFake } from "./framework/host"
export { defineHttpFake } from "./framework/http-fake"
export type {
    FakeHttpReply,
    FakeHttpRequest,
    HttpFakeContext,
    HttpFakeControlAction,
    HttpFakeHandler,
    HttpFakeRoute,
    HttpFakeSpec,
} from "./framework/http-fake"
export { FailureQueue, RequestLog, runBaseControl } from "./framework/failures"
export type { BaseControlTargets, RecordingHandle } from "./framework/failures"
export type { WebhookRequest } from "./framework/http-kit"
export { fakeTls, issueFakeTls } from "./framework/tls"
export type { FakeTls } from "./framework/tls"
export type { MailAttachment, ParsedMessage } from "./framework/mime"

export { smtpFake } from "./shared/smtp"
export type { SentMail, SmtpFakeClient } from "./shared/smtp"
export { openaiCompatibleFake } from "./shared/openai-compatible"
export type {
    OpenAiChatRequest,
    OpenAiCompatibleClient,
    OpenAiCompatibleOptions,
    ScriptedReply,
    ScriptedToolCall,
} from "./shared/openai-compatible"
