// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, ScanCommand } from "@aws-sdk/lib-dynamodb";

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 100;

const HEADERS = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "OPTIONS,GET"
};

const respond = (statusCode, body) => ({ statusCode, headers: HEADERS, body: JSON.stringify(body) });

// Returns the page size, or null when the value is not a whole number from 1 to MAX_LIMIT.
export const parseLimit = (raw) => {
    if (raw === undefined || raw === null || raw === '') {
        return DEFAULT_LIMIT;
    }
    if (!/^\d+$/.test(raw)) {
        return null;
    }
    const limit = Number(raw);
    return limit >= 1 && limit <= MAX_LIMIT ? limit : null;
};

// The pagination token is the table's LastEvaluatedKey as base64url JSON,
// so it is safe to pass in a query string without further encoding.
export const encodeKey = (key) => Buffer.from(JSON.stringify(key), 'utf8').toString('base64url');

// Returns the decoded key, or null when the token is not a key this table could have produced.
export const decodeKey = (token) => {
    let key;
    try {
        key = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
    } catch {
        return null;
    }
    const valid = key !== null && typeof key === 'object' && !Array.isArray(key)
        && Object.keys(key).length === 2
        && typeof key.id === 'string' && typeof key.timestamp === 'string';
    return valid ? key : null;
};

export const createHandler = ({ docClient, tableName }) => async (event) => {
    if (event.httpMethod !== 'GET') {
        return respond(405, { error: 'Method not allowed' });
    }

    const { limit: rawLimit, lastKey } = event.queryStringParameters ?? {};

    const limit = parseLimit(rawLimit);
    if (limit === null) {
        return respond(400, { error: `limit must be a whole number from 1 to ${MAX_LIMIT}` });
    }

    let exclusiveStartKey;
    if (lastKey !== undefined) {
        exclusiveStartKey = decodeKey(lastKey);
        if (exclusiveStartKey === null) {
            return respond(400, { error: 'lastKey is not a valid pagination token' });
        }
    }

    try {
        const data = await docClient.send(new ScanCommand({
            TableName: tableName,
            Limit: limit,
            ExclusiveStartKey: exclusiveStartKey
        }));
        const items = (data.Items ?? []).map(({ expiresAt, ...item }) => item);

        return respond(200, {
            items,
            count: items.length,
            lastKey: data.LastEvaluatedKey ? encodeKey(data.LastEvaluatedKey) : null
        });
    } catch (err) {
        console.error(JSON.stringify({ error: err.name, message: err.message }));
        return respond(500, { error: 'Failed to retrieve events' });
    }
};

export const handler = createHandler({
    docClient: DynamoDBDocumentClient.from(new DynamoDBClient({})),
    tableName: process.env.TABLE_NAME
});
