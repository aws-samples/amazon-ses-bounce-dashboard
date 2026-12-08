// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHandler, toItems, parseNotification } from '../src/ses_queue_handler/SesNotification.js';

const NOW = Date.parse('2026-01-01T00:00:00Z');

const mail = {
    timestamp: '2026-01-01T00:00:00.000Z',
    messageId: 'msg-1',
    source: 'sender@example.com',
    destination: ['a@example.com', 'b@example.com', 'c@example.com']
};

const bounce = (overrides = {}) => ({
    notificationType: 'Bounce',
    mail,
    bounce: {
        bounceType: 'Permanent',
        bounceSubType: 'General',
        timestamp: '2026-01-01T00:00:05.000Z',
        bouncedRecipients: [
            { emailAddress: 'b@example.com', status: '5.1.1', diagnosticCode: 'smtp; 550 5.1.1 user unknown' }
        ]
    },
    ...overrides
});

const complaint = {
    eventType: 'Complaint',
    mail,
    complaint: {
        timestamp: '2026-01-01T00:01:00.000Z',
        complaintFeedbackType: 'abuse',
        complainedRecipients: [{ emailAddress: 'a@example.com' }, { emailAddress: 'c@example.com' }]
    }
};

const snsEnvelope = (notification) => JSON.stringify({ Type: 'Notification', MessageId: 'sns-1', Message: JSON.stringify(notification) });
const record = (messageId, body) => ({ messageId, body });

let puts;
let handler;

beforeEach(() => {
    puts = [];
    const docClient = { send: async (cmd) => { puts.push(cmd.input); return {}; } };
    handler = createHandler({ docClient, tableName: 'events', retentionDays: 30 });
    mock.method(console, 'info', () => {});
    mock.method(console, 'error', () => {});
});

test('parses raw delivery and SNS envelope bodies the same way', () => {
    assert.deepEqual(parseNotification(JSON.stringify(bounce())), bounce());
    assert.deepEqual(parseNotification(snsEnvelope(bounce())), bounce());
});

test('records the bounced recipient, not the first destination', () => {
    const [item] = toItems(bounce(), { retentionDays: 30, now: NOW });
    assert.equal(item.recipient, 'b@example.com');
    assert.equal(item.id, 'msg-1#b@example.com');
    assert.equal(item.timestamp, '2026-01-01T00:00:05.000Z');
    assert.equal(item.reason, 'Permanent: General');
    assert.equal(item.suppress, true);
    assert.equal(item.detail, 'smtp; 550 5.1.1 user unknown');
    assert.equal(item.expiresAt, NOW / 1000 + 30 * 86400);
});

test('marks transient bounces as not to be removed', () => {
    const n = bounce();
    n.bounce.bounceType = 'Transient';
    n.bounce.bounceSubType = 'MailboxFull';
    const [item] = toItems(n, { now: NOW });
    assert.equal(item.reason, 'Transient: MailboxFull');
    assert.equal(item.suppress, false);
});

test('writes one item per complained recipient and accepts eventType', () => {
    const items = toItems(complaint, { now: NOW });
    assert.deepEqual(items.map(i => i.recipient), ['a@example.com', 'c@example.com']);
    assert.ok(items.every(i => i.type === 'Complaint' && i.reason === 'abuse' && i.suppress));
});

test('ignores delivery notifications', () => {
    assert.deepEqual(toItems({ notificationType: 'Delivery', mail }), []);
});

test('processes every record in a batch of 10', async () => {
    const records = Array.from({ length: 10 }, (_, i) => {
        const n = bounce({ mail: { ...mail, messageId: `msg-${i}` } });
        return record(`sqs-${i}`, JSON.stringify(n));
    });
    const result = await handler({ Records: records });
    assert.deepEqual(result, { batchItemFailures: [] });
    assert.equal(puts.length, 10);
    assert.equal(new Set(puts.map(p => p.Item.id)).size, 10);
    assert.ok(puts.every(p => p.TableName === 'events'));
});

test('reports only the failing records for retry', async () => {
    const missingRecipients = bounce();
    delete missingRecipients.bounce.bouncedRecipients;
    const result = await handler({
        Records: [
            record('good-1', JSON.stringify(bounce())),
            record('bad-json', '{not json'),
            record('bad-fields', JSON.stringify(missingRecipients)),
            record('good-2', snsEnvelope(complaint))
        ]
    });
    assert.deepEqual(result.batchItemFailures, [{ itemIdentifier: 'bad-json' }, { itemIdentifier: 'bad-fields' }]);
    assert.equal(puts.length, 3);
});

test('reports a record for retry when DynamoDB rejects the write', async () => {
    const failing = createHandler({ docClient: { send: async () => { throw new Error('throttled'); } }, tableName: 'events' });
    const result = await failing({ Records: [record('sqs-1', JSON.stringify(bounce()))] });
    assert.deepEqual(result.batchItemFailures, [{ itemIdentifier: 'sqs-1' }]);
});

test('does not log email addresses', async () => {
    await handler({ Records: [record('ok', JSON.stringify(bounce())), record('bad', '{"mail": "x@example.com"')] });
    const logged = [...console.info.mock.calls, ...console.error.mock.calls].flatMap(c => c.arguments).join(' ');
    assert.doesNotMatch(logged, /@example\.com/);
});
