// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";

const SUPPORTED_TYPES = new Set(['Bounce', 'Complaint']);
const SECONDS_PER_DAY = 86400;
const DEFAULT_RETENTION_DAYS = 365;

// Thrown when a notification parses but lacks fields we need. Its message
// contains no email addresses, so it is safe to log.
export class InvalidNotificationError extends Error {
    constructor(message) {
        super(message);
        this.name = 'InvalidNotificationError';
    }
}

// With SNS raw message delivery the SQS body is the SES notification itself.
// Without it, SNS wraps the notification in an envelope whose Message field
// holds the SES JSON as a string. Accept both.
export const parseNotification = (body) => {
    const parsed = JSON.parse(body);
    if (parsed?.Type === 'Notification' && typeof parsed.Message === 'string') {
        return JSON.parse(parsed.Message);
    }
    return parsed;
};

const requireString = (value, field) => {
    if (typeof value !== 'string' || value === '') {
        throw new InvalidNotificationError(`Notification is missing ${field}`);
    }
    return value;
};

const requireRecipients = (list, field) => {
    if (!Array.isArray(list) || list.length === 0) {
        throw new InvalidNotificationError(`Notification is missing ${field}`);
    }
    return list.map((r, i) => ({ ...r, emailAddress: requireString(r?.emailAddress, `${field}[${i}].emailAddress`) }));
};

// Converts one SES notification into one DynamoDB item per affected recipient.
// Returns [] for notification types this dashboard does not track (e.g. Delivery).
export const toItems = (notification, { retentionDays = DEFAULT_RETENTION_DAYS, now = Date.now() } = {}) => {
    // Identity notifications use notificationType; configuration-set event publishing uses eventType.
    const type = notification?.eventType ?? notification?.notificationType;
    if (!SUPPORTED_TYPES.has(type)) {
        return [];
    }

    const mail = notification.mail;
    const messageId = requireString(mail?.messageId, 'mail.messageId');
    const from = requireString(mail?.source, 'mail.source');
    const expiresAt = Math.floor(now / 1000) + retentionDays * SECONDS_PER_DAY;

    const base = (recipient, timestamp) => ({
        // Recipient is part of the key so one message can record several bounced addresses,
        // and a retried SQS message overwrites its own items instead of duplicating them.
        id: `${messageId}#${recipient}`,
        timestamp: timestamp || mail.timestamp || new Date(now).toISOString(),
        type,
        from,
        recipient,
        messageId,
        expiresAt
    });

    if (type === 'Bounce') {
        const bounce = notification.bounce;
        const recipients = requireRecipients(bounce?.bouncedRecipients, 'bounce.bouncedRecipients');
        const bounceType = bounce.bounceType || 'Undetermined';
        return recipients.map(r => ({
            ...base(r.emailAddress, bounce.timestamp),
            reason: bounce.bounceSubType ? `${bounceType}: ${bounce.bounceSubType}` : bounceType,
            // Only permanent bounces should be removed from a mailing list; transient ones may succeed later.
            suppress: bounceType === 'Permanent',
            detail: r.diagnosticCode || r.status || ''
        }));
    }

    const complaint = notification.complaint;
    const recipients = requireRecipients(complaint?.complainedRecipients, 'complaint.complainedRecipients');
    return recipients.map(r => ({
        ...base(r.emailAddress, complaint.timestamp),
        reason: complaint.complaintFeedbackType || 'Not specified',
        suppress: true,
        detail: complaint.complaintSubType || ''
    }));
};

export const createHandler = ({ docClient, tableName, retentionDays }) => async (event) => {
    const batchItemFailures = [];

    for (const record of event.Records ?? []) {
        try {
            const items = toItems(parseNotification(record.body), { retentionDays });
            await Promise.all(items.map(item =>
                docClient.send(new PutCommand({ TableName: tableName, Item: item }))
            ));
            console.info(JSON.stringify({ sqsMessageId: record.messageId, stored: items.length }));
        } catch (err) {
            // Log the error class only: JSON.parse messages can quote parts of the body, which holds email addresses.
            const message = err instanceof InvalidNotificationError ? err.message : undefined;
            console.error(JSON.stringify({ sqsMessageId: record.messageId, error: err.name, message }));
            batchItemFailures.push({ itemIdentifier: record.messageId });
        }
    }

    // With ReportBatchItemFailures enabled, only these records return to the queue for retry.
    return { batchItemFailures };
};

const parseRetentionDays = (value) => {
    const days = Number.parseInt(value, 10);
    return Number.isInteger(days) && days > 0 ? days : DEFAULT_RETENTION_DAYS;
};

export const handler = createHandler({
    docClient: DynamoDBDocumentClient.from(new DynamoDBClient({})),
    tableName: process.env.TABLE_NAME,
    retentionDays: parseRetentionDays(process.env.RETENTION_DAYS)
});
