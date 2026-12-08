// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

const PAGE_SIZE = 100;          // The API's maximum page size
const MAX_PAGES = 50;           // Stop after 5,000 events so a large table cannot hang the page
const MAX_RETRIES = 3;          // Retries per page when the API throttles (HTTP 429)
const RETRY_DELAY_MS = 1000;

const tableBody = document.querySelector("table tbody");
const statusEl = document.getElementById('status');
const reloadBtn = document.getElementById('reload-btn');
const exportBtn = document.getElementById('export-btn');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const setStatus = (text, isError = false) => {
    statusEl.textContent = text;
    statusEl.classList.toggle('status-error', isError);
};

const fetchPage = async (lastKey) => {
    const url = new URL(SES_URL);
    url.searchParams.set('limit', PAGE_SIZE);
    if (lastKey) {
        url.searchParams.set('lastKey', lastKey);
    }

    for (let attempt = 0; ; attempt++) {
        const response = await fetch(url);
        if (response.status === 429 && attempt < MAX_RETRIES) {
            await sleep(RETRY_DELAY_MS * (attempt + 1));
            continue;
        }
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }
        return response.json();
    }
};

// The API scans the table one page at a time in no particular order,
// so collect every page, then sort newest first.
const fetchAllEvents = async () => {
    const items = [];
    let lastKey = null;
    let pages = 0;
    do {
        const page = await fetchPage(lastKey);
        items.push(...page.items);
        lastKey = page.lastKey;
        pages++;
    } while (lastKey && pages < MAX_PAGES);

    items.sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
    return { items, truncated: Boolean(lastKey) };
};

const renderRow = (event) => {
    const row = tableBody.insertRow();
    const cells = [
        event.timestamp,
        event.type,
        event.reason,
        event.suppress === undefined ? '' : (event.suppress ? 'Yes' : 'No'),
        event.from,
        event.recipient,
        event.detail,
        event.messageId
    ];
    // textContent, never innerHTML: these values come from email headers and bounce reports.
    cells.forEach(value => { row.insertCell().textContent = value ?? ''; });
};

const loadAllData = async () => {
    if (!SES_URL) {
        setStatus('SES_URL is not configured in parameters.js', true);
        return;
    }

    reloadBtn.disabled = true;
    reloadBtn.textContent = 'Loading...';

    try {
        const { items, truncated } = await fetchAllEvents();
        tableBody.replaceChildren();
        items.forEach(renderRow);

        const now = new Date();
        const shown = truncated ? `Showing the first ${items.length} events found.` : `${items.length} events.`;
        setStatus(`${shown} Updated on ${now.toLocaleDateString()} at ${now.toLocaleTimeString()}`);
    } catch (err) {
        console.error('Failed to load data:', err);
        setStatus(`Error loading data: ${err.message}`, true);
    } finally {
        reloadBtn.disabled = false;
        reloadBtn.textContent = 'Reload Data';
    }
};

reloadBtn.addEventListener('click', loadAllData);
exportBtn.addEventListener('click', exportToCSV);

loadAllData();
