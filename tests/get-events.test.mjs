// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHandler, encodeKey, decodeKey, parseLimit, DEFAULT_LIMIT, MAX_LIMIT } from '../src/get_events/getEvents.js';

const KEY = { id: 'msg-1#b@example.com', timestamp: '2026-01-01T00:00:05.000Z' };

let scans;
let handler;
const get = (queryStringParameters = null) => handler({ httpMethod: 'GET', queryStringParameters });

beforeEach(() => {
    scans = [];
    const docClient = {
        send: async (cmd) => {
            scans.push(cmd.input);
            return { Items: [{ ...KEY, type: 'Bounce', expiresAt: 123 }], LastEvaluatedKey: KEY };
        }
    };
    handler = createHandler({ docClient, tableName: 'events' });
    mock.method(console, 'error', () => {});
});

test('returns a page of items without the TTL attribute', async () => {
    const res = await get();
    const body = JSON.parse(res.body);
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['Access-Control-Allow-Origin'], '*');
    assert.deepEqual(body.items, [{ ...KEY, type: 'Bounce' }]);
    assert.equal(body.count, 1);
    assert.deepEqual(decodeKey(body.lastKey), KEY);
    assert.equal(scans[0].Limit, DEFAULT_LIMIT);
    assert.equal(scans[0].ExclusiveStartKey, undefined);
});

test('passes a valid lastKey through as ExclusiveStartKey', async () => {
    const res = await get({ limit: '10', lastKey: encodeKey(KEY) });
    assert.equal(res.statusCode, 200);
    assert.equal(scans[0].Limit, 10);
    assert.deepEqual(scans[0].ExclusiveStartKey, KEY);
});

test('rejects invalid limits with 400', async () => {
    for (const limit of ['abc', '0', '-1', '1.5', String(MAX_LIMIT + 1)]) {
        const res = await get({ limit });
        assert.equal(res.statusCode, 400, `limit=${limit}`);
    }
    assert.equal(scans.length, 0);
    assert.equal(parseLimit(String(MAX_LIMIT)), MAX_LIMIT);
});

test('rejects malformed or foreign lastKey tokens with 400', async () => {
    const tokens = ['%%%', encodeKey([]), encodeKey({ id: 'x' }), encodeKey({ id: 'x', timestamp: 'y', extra: 1 }), encodeKey({ id: 1, timestamp: 'y' })];
    for (const lastKey of tokens) {
        const res = await get({ lastKey });
        assert.equal(res.statusCode, 400, `lastKey=${lastKey}`);
    }
    assert.equal(scans.length, 0);
});

test('returns 405 with CORS headers for other methods', async () => {
    const res = await handler({ httpMethod: 'POST' });
    assert.equal(res.statusCode, 405);
    assert.equal(res.headers['Access-Control-Allow-Origin'], '*');
});

test('returns 500 without leaking the error when DynamoDB fails', async () => {
    const failing = createHandler({ docClient: { send: async () => { throw new Error('secret detail'); } }, tableName: 'events' });
    const res = await failing({ httpMethod: 'GET' });
    assert.equal(res.statusCode, 500);
    assert.doesNotMatch(res.body, /secret detail/);
});
