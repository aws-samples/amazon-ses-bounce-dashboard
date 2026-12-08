# Changelog

All notable changes to this project are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [2.0.0] - 2026-12

### Breaking changes

- Stored events have a new shape. The `Error` attribute is replaced by `reason`, `suppress` and `detail`, and `messageId` is added. Rows written by earlier versions show a blank reason in the dashboard.
- The event `id` is now `<SES message ID>#<recipient>`, so one message that bounces for several recipients produces one event per recipient.
- The `lastKey` pagination token is now base64url-encoded JSON. Tokens from earlier versions are rejected with HTTP 400.
- `limit` must be a whole number from 1 to 100. Other values return HTTP 400.
- The Lambda functions run on `nodejs24.x` and need Node.js 24 or later locally.
- Each function's log group is now a stack resource with a generated name. Updating an existing stack deletes the old `/aws/lambda/...` log groups and their logs.

### Added

- One event per bounced or complained recipient, with bounce type and sub-type, complaint feedback type and the diagnostic code.
- A `suppress` flag that marks permanent bounces and complaints as addresses to remove. Transient bounces are not marked.
- Support for SES identity notifications (`notificationType`) as well as configuration-set event publishing (`eventType`).
- `AlarmEmail` template parameter and an `AlarmTopic` SNS topic that both CloudWatch alarms publish to.
- `RetentionDays` template parameter (default 365). Events expire through DynamoDB TTL.
- API Gateway throttling: 5 requests per second, burst of 10. The unthrottled `Stage` stage that SAM also created alongside `Prod` is removed.
- SQS-managed encryption on both queues.
- Unit tests for both Lambda functions (`npm test`), and a root `package.json` with `install:all` and `test` scripts.
- Dashboard columns for reason, remove-from-list, detail and message ID.
- A README notice that the sample is a demonstration and its API has no authentication.

### Changed

- Updated `@aws-sdk/client-dynamodb` and `@aws-sdk/lib-dynamodb` to 3.1186.0. Removed `@aws-sdk/util-dynamodb`; both functions use the DynamoDB document client.
- Moved `http-server` to a dev dependency of the dashboard and refreshed its lock file, which clears two moderate `npm audit` advisories.
- The dashboard fetches every page of events, up to 5,000, sorts them newest first and retries when the API returns HTTP 429.
- The dashboard's local server listens on `127.0.0.1` instead of all network interfaces.
- The queue processor can only write to the table, and the API function can only read from it. Both previously had full read and write access.
- SQS visibility timeout raised from 90 to 185 seconds (6 times the function timeout plus the batching window).
- The DLQ alarm uses the `Maximum` statistic, and both alarms treat missing data as not breaching.
- `buildspec.yml` installs the function dependencies, runs the tests and packages with `sam build` and `sam package`.
- Rewrote the README to match the current behaviour.

### Fixed

- No events were stored. The subscription uses raw message delivery but the processor expected an SNS envelope, so every message failed and went to the dead-letter queue.
- SNS could not deliver to the queue. The queue policy granted the account instead of the `sns.amazonaws.com` service principal.
- Only the first message of each SQS batch was processed. With a batch size of 10, the other 9 were deleted unprocessed.
- One invalid message failed the whole batch and caused valid messages to be retried. Failures are now reported per message.
- The stored recipient was the first address the message was sent to, not the address that bounced or complained.
- A malformed `lastKey` crashed the API function and returned HTTP 502.
- The 405 response had no CORS headers.
- CSV cells starting with `=`, `+`, `-` or `@` could run as spreadsheet formulas.
- Invalid dashboard HTML (`<br></br>`, header cells outside a table row).

### Security

- Function logs no longer contain email addresses. They record SQS message IDs and error types only.

### Removed

- `IMPROVEMENTS.md`. Its content is superseded by this file.

## [1.1.0] - 2025-10-05

### Added

- Dead-letter queue with 3 receive attempts, and CloudWatch alarms for the dead-letter queue and queue processor errors.
- Pagination parameters `limit` and `lastKey` on the events API.
- DynamoDB point-in-time recovery.
- X-Ray tracing on the Lambda functions.
- Loading state and error messages in the dashboard.

### Changed

- DynamoDB billing changed from provisioned (5 read and 5 write units) to on-demand.
- SQS batch size raised from 1 to 10. This turned the first-record-only processing in 1.0.0 into silent data loss, fixed in 2.0.0.
- SQS message retention extended from 5 minutes to 14 days.
- Lambda timeout raised from 10 to 30 seconds.
- Log retention reduced from 14 to 7 days.
- Dashboard cells show plain values instead of JSON-quoted strings.

## [1.0.0] - 2023-04-04

### Added

- Initial release: SQS queue subscribed to an SES bounce and complaint SNS topic, a Lambda function that stores events in DynamoDB, an API Gateway endpoint that returns them, and a static dashboard with CSV export.
