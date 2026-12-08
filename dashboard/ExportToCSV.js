// Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
// SPDX-License-Identifier: MIT-0

// Spreadsheet apps run a cell that starts with one of these characters as a formula.
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

const toCsvCell = (text) => {
    const safe = FORMULA_PREFIX.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
};

const exportToCSV = () => {
    const rows = Array.from(document.querySelectorAll('table tr'));

    if (rows.length <= 1) {
        alert('No data to export');
        return;
    }

    const csv = rows.map(row =>
        Array.from(row.querySelectorAll('td, th'))
            .map(cell => toCsvCell(cell.textContent.trim()))
            .join(',')
    ).join('\r\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = `ses-events-${new Date().toISOString().split('T')[0]}.csv`;
    link.style.display = 'none';

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
};
