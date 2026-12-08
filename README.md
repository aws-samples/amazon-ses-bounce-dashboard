# Complaints and Bounce Reports from Amazon Simple Email Service (Amazon SES)

Bounce and complaint rates can have a negative impact on your sender reputation, and a bad sender reputation makes it less likely that the emails you send will reach your recipients' inboxes.
This sample shows how you can retrieve a list of bounces and complaints from Amazon SES and display them on a simple dashboard.
You can remove the email addresses associated with permanent bounces and complaints from your recipient list. This measure will help protect your deliverability and inbox placement rates.

![Application Architecture](Application_Architecture.png)

> **Demonstration only: this sample has no authentication.** The events API that the stack deploys is a public Amazon API Gateway endpoint. Anyone who knows its URL can read every stored event, including sender and recipient email addresses. Deploy it only in a test account with test data, delete the stack when you have finished, and add authentication (for example Amazon Cognito or IAM authorization) before using the pattern with real recipients.

**Important:** This application uses various AWS services and there are costs associated with these services after the Free Tier usage. See the [AWS Pricing page](https://aws.amazon.com/pricing/) for details. You are responsible for any AWS costs incurred. No warranty is implied in this example.

## Project Structure

```bash
.
├── README.md                      <-- This instructions file
├── CHANGELOG.md                   <-- Release history
├── template.yaml                  <-- AWS SAM template for backend infrastructure
├── buildspec.yml                  <-- Optional AWS CodeBuild build specification
├── package.json                   <-- Test and install scripts
├── dashboard/                     <-- Frontend dashboard code
│   ├── index.html
│   ├── main.js
│   ├── main.css
│   ├── ExportToCSV.js
│   └── parameters.js              <-- Configure API endpoint here
├── src/
│   ├── ses_queue_handler/         <-- Lambda function that stores SQS messages in DynamoDB
│   │   ├── SesNotification.js
│   │   └── package.json
│   └── get_events/                <-- Lambda function behind the events API
│       ├── getEvents.js
│       └── package.json
└── tests/                         <-- Unit tests for both Lambda functions
```

## Features

- Stores every bounced and complained recipient as its own event, with bounce type, sub-type and diagnostic detail
- Marks which addresses to remove from your list: permanent bounces and complaints, but not transient bounces
- Accepts both SES identity notifications and configuration-set event publishing
- Processes SQS messages in batches of 10 and retries only the messages that failed
- Dead-letter queue and CloudWatch alarms, with optional email notification
- Events expire after a configurable number of days (DynamoDB TTL, default 365)
- Dashboard loads every page of events, newest first, and exports them to CSV
- On-demand DynamoDB billing and X-Ray tracing

## Requirements

* An AWS account ([Create an AWS account](https://portal.aws.amazon.com/gp/aws/developer/registration/index.html) if you do not already have one)
* AWS CLI configured with permissions to create the resources in `template.yaml`
* [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/serverless-sam-cli-install.html). Tested with version 1.170.0.
* [Node.js 24 or later](https://nodejs.org/en/download/). The Lambda functions run on the `nodejs24.x` runtime.

## Prerequisites

1. An existing Amazon SES identity (verified email address or domain)
2. An Amazon SNS topic that receives bounce and complaint notifications from SES, through either [identity notifications](https://docs.aws.amazon.com/ses/latest/dg/configure-sns-notifications.html) or a [configuration set event destination](https://docs.aws.amazon.com/ses/latest/dg/event-publishing-add-event-destination-sns.html)
3. The Amazon Resource Name (ARN) of the SNS topic (for example `arn:aws:sns:us-east-1:123456789012:ses-bounce-notification`). The topic must be in the same account and Region as the stack.

## Installation

### 1. Clone the Repository

```bash
git clone https://github.com/aws-samples/simple-ses-dashboard
cd simple-ses-dashboard
```

### 2. Install Dependencies and Run the Tests

```bash
npm run install:all
npm test
```

`install:all` installs the dependencies of both Lambda functions and of the dashboard.

### 3. Deploy Backend Infrastructure

```bash
sam build
sam deploy --guided
```

**Deployment Configuration:**

When prompted, provide the following:
- **Stack Name**: `ses-dashboard` (or your preferred name)
- **AWS Region**: The Region of your SNS topic (for example `us-east-1`)
- **Parameter BounceSNSTopic**: ARN of your SNS topic
- **Parameter AlarmEmail**: An email address for alarm notifications, or leave it empty
- **Parameter RetentionDays**: How many days to keep each event (default `365`)
- **Confirm changes before deploy**: `Y`
- **Allow SAM CLI IAM role creation**: `Y`
- **Disable rollback**: `N`
- **GetEventsFunction has no authentication. Is this okay?**: `y`. This sample is a demonstration and the API is deliberately unauthenticated (see the note at the top of this file).
- **Save arguments to configuration file**: `Y`

If you set **AlarmEmail**, confirm the subscription from the email that Amazon SNS sends you. Alarms are not delivered until you do.

### 4. Note the Outputs

After a successful deployment, save these outputs:
- **EventsAPI**: API Gateway endpoint URL
- **DLQUrl**: Dead-letter queue URL (for troubleshooting)
- **TableName**: DynamoDB table name
- **AlarmTopicArn**: SNS topic that the CloudWatch alarms publish to

### 5. Configure the Dashboard

Edit `dashboard/parameters.js` and set your API endpoint:

```javascript
const SES_URL = "https://xxxxxxxxxx.execute-api.us-east-1.amazonaws.com/Prod";
```

### 6. Start the Dashboard

```bash
cd dashboard
npm run serve
```

Open `http://127.0.0.1:8080`. The server listens on your own machine only.

## Usage

### Dashboard

- **Reload Data** fetches every page of events from the API and shows them newest first. The dashboard stops after 5,000 events and says so in the status line.
- **Remove from list** is `Yes` for permanent bounces and complaints. Transient bounces (for example a full mailbox) show `No`, because later messages to that address may succeed.
- **Export to CSV** downloads the rows on screen. Cells that start with `=`, `+`, `-` or `@` are prefixed with `'` so spreadsheet apps do not run them as formulas.

### API

**GET /** returns stored bounce and complaint events, one page at a time, in no particular order.

Query parameters:
- `limit` (optional): number of events to return, from 1 to 100 (default 50)
- `lastKey` (optional): the `lastKey` value from the previous response, to fetch the next page

An invalid `limit` or `lastKey` returns HTTP 400. The API is throttled to 5 requests per second with a burst of 10, and returns HTTP 429 above that.

Example:
```bash
curl "https://your-api-url.amazonaws.com/Prod?limit=10"
```

Response:
```json
{
  "items": [
    {
      "id": "0100019a-example-message-id#recipient@example.com",
      "timestamp": "2026-01-05T19:30:00.000Z",
      "type": "Bounce",
      "from": "sender@example.com",
      "recipient": "recipient@example.com",
      "messageId": "0100019a-example-message-id",
      "reason": "Permanent: General",
      "suppress": true,
      "detail": "smtp; 550 5.1.1 user unknown"
    }
  ],
  "count": 1,
  "lastKey": null
}
```

## Tests

```bash
npm test
```

The tests use Node.js's built-in test runner and replace DynamoDB with a stub, so they need no AWS credentials.

## Monitoring

### CloudWatch Alarms

The stack includes two alarms. Both publish to the **AlarmTopicArn** topic.
1. **DLQAlarm** goes into alarm when any message is in the dead-letter queue. A message lands there after it fails processing 3 times.
2. **ProcessSESQueueErrorAlarm** goes into alarm when more than 5 invocations of the queue processor fail within 5 minutes. A single bad message does not fail the invocation; it is retried on its own and counted by DLQAlarm.

### CloudWatch Logs

Each function writes to its own log group with 7-day retention. Find them from the function's **Monitor** tab in the Lambda console. The functions log message IDs and error types, not email addresses.

### X-Ray Tracing

X-Ray tracing is enabled for both Lambda functions and the API. View traces in the AWS X-Ray console.

## Troubleshooting

### Messages Not Appearing in the Dashboard

1. Send a test message to the SES mailbox simulator, for example `bounce@simulator.amazonses.com`, from your verified identity.
2. Check that the SNS topic has a confirmed subscription to the stack's queue.
3. Check the queue processor's log group for errors.
4. Check the dead-letter queue for messages that failed 3 times.

### API Returns Empty Results

1. Check that the DynamoDB table has items.
2. Check the events API function's log group for errors.

### CSV Export Issues

1. Check that your browser allows downloads.
2. Check the browser console for JavaScript errors.
3. Check that the table has rows before exporting.

## Cleanup

Delete the stack:

```bash
sam delete
```

Or in the AWS Management Console, open CloudFormation, select your stack (`ses-dashboard`) and choose **Delete**. This deletes the table and every stored event.

## Architecture

**Components:**
- **SNS topic** (yours): receives bounce and complaint notifications from SES
- **SQS queue**: subscribed to the topic with raw message delivery, buffers messages for processing
- **Dead-letter queue**: holds messages that failed processing 3 times
- **Lambda (ProcessSESQueue)**: stores one event per affected recipient in DynamoDB
- **Lambda (GetEventsFunction)**: reads events for the API, with read-only table access
- **DynamoDB table**: stores events, deleted automatically after `RetentionDays`
- **API Gateway**: public, unauthenticated REST API endpoint
- **CloudWatch and SNS alarm topic**: logs, alarms and alarm notifications

**Flow:**
1. SES publishes a bounce or complaint notification to your SNS topic.
2. SNS delivers it to the SQS queue.
3. Lambda reads up to 10 messages at a time and stores each bounced or complained recipient in DynamoDB.
4. A message that fails is retried on its own, and moves to the dead-letter queue after 3 attempts.
5. The dashboard reads the events through API Gateway.

## Cost

- **DynamoDB**: on-demand billing, charged per request and per GB stored
- **Lambda**: charged only when processing events or serving API requests
- **API Gateway**: charged per API call
- **CloudWatch Logs**: 7-day retention

Every dashboard reload reads the whole table, one API call per 100 events, so read cost grows with the number of stored events. Use the [AWS Pricing Calculator](https://calculator.aws/) to estimate cost for your volume.

## Security

- **No authentication**: this is a demonstration. The events API is public and returns email addresses. See the note at the top of this file.
- API Gateway throttling limits the API to 5 requests per second.
- DynamoDB encryption at rest and point-in-time recovery are enabled. SQS queues use SQS-managed encryption.
- The queue policy lets SNS deliver to the queue only from your bounce topic.
- The queue processor can only write to the table, and the API function can only read from it.
- The dashboard's local server listens on `127.0.0.1` only.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines.

## License

This library is licensed under the MIT-0 License. See the LICENSE file.

## Support

If you have questions or issues, check the CloudWatch logs for errors, then open an issue in the GitHub repository.

---

Copyright 2025 Amazon.com, Inc. or its affiliates. All Rights Reserved.

SPDX-License-Identifier: MIT-0
