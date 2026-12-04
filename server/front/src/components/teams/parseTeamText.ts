import { parse as parseYaml } from 'yaml';

type Team = { name: string; ip: string };
type ParseError = 'noRecords' | 'incomplete' | 'invalidAddress' | 'ambiguous' | 'unknownFormat';
type ParseResult = { teams: Team[]; error?: never } | { teams?: never; error: ParseError };
type Row = { value: unknown; label?: string };
type Fields = Record<string, unknown>;

const nameFields = ['name', 'teamname', 'team'];
const addressFields = ['ip', 'teamip', 'ipaddress', 'address', 'host', 'vulnbox'];
const listFields = ['teams', 'scoreboard'];
const wrapperFields = ['data', 'value'];

function isRecord(value: unknown): value is Fields {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizedKey(key: string) {
    return key.toLowerCase().replace(/[_\s-]/g, '');
}

function matchingFields(record: Fields, fields: string[]) {
    return Object.entries(record)
        .filter(([key]) => fields.includes(normalizedKey(key)))
        .map(([, value]) => value);
}

function hasAddressSyntax(value: unknown): value is string {
    if (typeof value !== 'string') return false;
    const ip = value.trim();
    const octets = ip.split('.');
    if (octets.length === 4 && octets.every(
        octet => /^(?:0|[1-9]\d{0,2})$/.test(octet) && Number(octet) <= 255
    )) return true;

    if (!ip.includes(':') || !/^[\da-f:.]+$/i.test(ip)) return false;
    try {
        new URL(`http://[${ip}]`);
        return true;
    } catch {
        return false;
    }
}

function readRow({ value, label = '' }: Row): Team | ParseError {
    if (hasAddressSyntax(value)) return { name: label, ip: value.trim() };
    if (!isRecord(value)) return 'invalidAddress';

    const namedAddresses = matchingFields(value, addressFields);
    const addresses = namedAddresses.length ? namedAddresses : Object.values(value).filter(hasAddressSyntax);
    if (addresses.length === 0 || !addresses.every(hasAddressSyntax)) return 'invalidAddress';
    const ips = Array.from(new Set(addresses.map(ip => ip.trim())));
    if (ips.length > 1) return 'ambiguous';

    const names = matchingFields(value, nameFields);
    if (names.some(name => name != null && typeof name !== 'string')) return 'unknownFormat';
    const explicitNames = names.filter((name): name is string => typeof name === 'string')
        .map(name => name.trim()).filter(Boolean);
    if (new Set(explicitNames).size > 1) return 'ambiguous';
    if (names.length || label || namedAddresses.length) return { name: explicitNames[0] || label, ip: ips[0] };

    const textFields = Object.values(value).filter((field): field is string =>
        typeof field === 'string' && field.trim() !== '' && !hasAddressSyntax(field)
    );
    if (textFields.length > 1) return 'ambiguous';
    return { name: textFields[0]?.trim() || '', ip: ips[0] };
}

function makePreview(rows: Row[]): ParseResult {
    if (!rows.length) return { error: 'noRecords' };

    const teams: Team[] = [];
    for (const row of rows) {
        const team = readRow(row);
        if (typeof team === 'string') return { error: team };
        teams.push(team);
    }

    const names = new Set(teams.map(team => team.name));
    let number = 1;
    for (const team of teams) {
        if (team.name) continue;
        while (names.has(`team_${number}`)) number += 1;
        team.name = `team_${number++}`;
    }
    return { teams };
}

function locateLists(value: Fields, depth = 0): unknown[] {
    if (depth >= 12) return [];
    const lists = matchingFields(value, listFields);
    for (const wrapper of matchingFields(value, wrapperFields)) {
        if (isRecord(wrapper)) lists.push(...locateLists(wrapper, depth + 1));
    }
    return lists;
}

function asRows(value: unknown, explicitList = false): Row[] | undefined {
    if (Array.isArray(value)) return value.map(value => ({ value }));
    if (hasAddressSyntax(value)) return [{ value }];
    if (!isRecord(value)) return undefined;
    if (matchingFields(value, addressFields).length || matchingFields(value, nameFields).length) return [{ value }];

    const entries = Object.entries(value);
    if (explicitList || entries.every(([, item]) => isRecord(item)) || entries.some(([, item]) => hasAddressSyntax(item))) {
        return entries.map(([key, value]) => ({ value, label: /^\d+$/.test(key) ? '' : key.trim() }));
    }
    return undefined;
}

function findUnlabelledLists(value: unknown, depth = 0): Row[][] {
    if (depth >= 12) return [];
    const rows = asRows(value);
    if (rows?.some(({ value }) => hasAddressSyntax(value) || (
        isRecord(value) && (
            matchingFields(value, addressFields).length > 0 || Object.values(value).some(hasAddressSyntax)
        )
    ))) return [rows];

    return isRecord(value)
        ? Object.values(value).flatMap(child => findUnlabelledLists(child, depth + 1))
        : [];
}

function parseStructured(value: unknown): ParseResult {
    const lists = isRecord(value) ? locateLists(value) : [];
    if (lists.length > 1) return { error: 'ambiguous' };
    if (lists.length === 1 || Array.isArray(value) || hasAddressSyntax(value)) {
        const rows = asRows(lists.length === 1 ? lists[0] : value, lists.length === 1);
        return rows ? makePreview(rows) : { error: 'noRecords' };
    }

    const candidates = findUnlabelledLists(value);
    if (candidates.length > 1) return { error: 'ambiguous' };
    if (candidates.length === 1) return makePreview(candidates[0]);
    if (isRecord(value) && matchingFields(value, nameFields).length) return { error: 'invalidAddress' };
    return { error: 'noRecords' };
}

function readJson(source: string): unknown {
    try {
        return JSON.parse(source);
    } catch {
        return undefined;
    }
}

function repairJsonEnvelope(source: string) {
    const fragment = source.replace(/,\s*$/, '').trimEnd();
    if (!/[}\]]$/.test(fragment)) return undefined;

    const closers: { token: string; start: number }[] = [];
    const tokens = fragment.matchAll(/"(?:\\[\s\S]|[^"\\])*"|["{}]|\[|\]/g);
    for (const match of Array.from(tokens)) {
        const [token] = match;
        if (token === '"') return undefined;
        if (token === '{') closers.push({ token: '}', start: match.index ?? 0 });
        if (token === '[') closers.push({ token: ']', start: match.index ?? 0 });
        if ((token === '}' || token === ']') && closers.pop()?.token !== token) return undefined;
    }
    if (!closers.length || closers.length > 12) return undefined;

    let repaired = fragment;
    for (const { token, start } of closers.reverse()) {
        repaired += token;
        if (token !== '}') continue;
        const record = readJson(repaired.slice(start));
        if (isRecord(record) && (
            matchingFields(record, nameFields).length || matchingFields(record, addressFields).length
            || Object.values(record).some(hasAddressSyntax)
        )) return undefined;
    }

    return readJson(repaired);
}

function readJsonFragment(source: string): unknown {
    const fragment = source.replace(/,\s*$/, '');
    return readJson(source)
        ?? readJson(`[${fragment}]`)
        ?? readJson(`{${fragment}}`)
        ?? repairJsonEnvelope(source);
}

function splitRow(line: string, separator: string) {
    const fields: string[] = [];
    let field = '';
    let quoted = false;
    for (let index = 0; index < line.length; index += 1) {
        const char = line[index];
        if (quoted && char === '"' && line[index + 1] === '"') {
            field += '""';
            index += 1;
        } else if (char === '"' && (quoted || field.trim() === '')) {
            quoted = !quoted;
            field += char;
        } else if (char === separator && !quoted) {
            fields.push(field);
            field = '';
        } else {
            field += char;
        }
    }
    if (quoted) return undefined;
    return [...fields, field].map(cell => {
        const value = cell.trim();
        return /^"(?:[^"]|"")*"$/.test(value) ? value.slice(1, -1).replace(/""/g, '"') : value;
    });
}

function parseTable(cells: (string[] | undefined)[], allowMarkdownRule = false): Row[] | ParseError | undefined {
    const first = cells[0];
    if (!first || first.length < 2) return undefined;
    const headers = first.map(normalizedKey);
    const nameColumn = headers.findIndex(field => nameFields.includes(field));
    const ipColumn = headers.findIndex(field => addressFields.includes(field));
    const hasHeader = ipColumn !== -1 && !first.some(hasAddressSyntax);
    if (!hasHeader && !cells.some(row => row?.some(hasAddressSyntax))) return undefined;
    if (hasHeader && headers.filter(field => addressFields.includes(field)).length > 1) return 'ambiguous';
    const ruleCells = cells[1]?.filter(Boolean);
    const markdownRule = allowMarkdownRule && ruleCells?.length && ruleCells.every(cell => /^:?-{3,}:?$/.test(cell));
    const dataRows = hasHeader ? cells.slice(markdownRule ? 2 : 1) : cells;
    const rows: Row[] = [];

    for (const row of dataRows) {
        if (!row || row.length !== first.length) return 'incomplete';
        if (hasHeader) {
            rows.push({ value: row[ipColumn], label: row[nameColumn] || '' });
            continue;
        }
        const ips = row.filter(hasAddressSyntax);
        if (!ips.length) return 'invalidAddress';
        if (ips.length > 1) return 'ambiguous';
        const labels = row.filter(cell => cell && cell !== ips[0] && !/^\d+(?:\.\d+)?$/.test(cell));
        if (labels.length > 1) return 'ambiguous';
        rows.push({ value: ips[0], label: labels[0] });
    }
    return rows;
}

function parseSpaceTable(lines: string[]): Row[] | ParseError | undefined {
    const aligned = lines.map(line => line.trim().split(/ {2,}/));
    const [first] = aligned;
    const hasAlignedHeader = !first.some(hasAddressSyntax)
        && first.some(cell => addressFields.includes(normalizedKey(cell)));
    if (first.length > 1 && aligned.every(row => row.length === first.length) && (
        hasAlignedHeader || aligned.some(row => row.some(hasAddressSyntax))
    )) {
        const table = parseTable(aligned);
        if (hasAlignedHeader || table !== 'ambiguous') return table;
    }

    const firstLine = lines[0].trim();
    if (firstLine.split(/\s+/).some(hasAddressSyntax)) return undefined;

    const headers = firstLine
        .replace(/\bteam\s+name\b/gi, 'team_name')
        .replace(/\bip\s+address\b/gi, 'ip_address')
        .split(/\s+/)
        .map(normalizedKey);
    const nameColumn = headers.findIndex(field => nameFields.includes(field));
    if (nameColumn === -1 || !headers.some(field => addressFields.includes(field))) return undefined;

    const rows = lines.slice(1).map(line => {
        const words = Array.from(line.matchAll(/\S+/g));
        const fields = words.map(([word]) => word);
        const nameWidth = fields.length - headers.length + 1;
        if (nameWidth < 1 && !(headers.length === 2 && hasAddressSyntax(line))) return undefined;
        const nameEnd = nameColumn + nameWidth;
        const name = nameWidth ? line.slice(words[nameColumn].index, words[nameEnd]?.index).trim() : '';
        return [
            ...fields.slice(0, nameColumn),
            name,
            ...fields.slice(nameEnd),
        ];
    });
    return parseTable([headers, ...rows]);
}

function parseLines(lines: string[]): ParseResult {
    if (lines.every(line => hasAddressSyntax(line))) return makePreview(lines.map(value => ({ value })));
    for (const separator of ['\t', '|', ',', ';']) {
        const result = parseTable(lines.map(line => splitRow(line, separator)), separator === '|');
        if (result !== undefined) return typeof result === 'string' ? { error: result } : makePreview(result);
    }

    const table = parseSpaceTable(lines);
    if (table !== undefined) return typeof table === 'string' ? { error: table } : makePreview(table);

    const rows: Row[] = [];
    for (const line of lines) {
        const addresses = Array.from(line.matchAll(/\S+/g)).filter(([value]) => hasAddressSyntax(value));
        if (addresses.length > 1) return { error: 'ambiguous' };
        if (!addresses.length) {
            rows.push({ value: undefined });
            continue;
        }

        const [address] = addresses;
        const start = address.index ?? 0;
        const before = line.slice(0, start).trim();
        const after = line.slice(start + address[0].length).trim();
        if (before && after) return { error: 'ambiguous' };
        rows.push({ label: before || after, value: address[0] });
    }
    if (rows.some(row => row.value !== undefined)) return makePreview(rows);
    return { error: 'unknownFormat' };
}

export function parseTeamText(input: string): ParseResult {
    const source = input.trim();
    if (!source) return { teams: [] };
    if (/^[{[]/.test(source) || /^"(?:\\.|[^"\\])*"\s*:/.test(source)) {
        const json = readJsonFragment(source);
        if (json !== undefined) return parseStructured(json);
        const bracketTag = /^(?:\[[^\]\r\n{}"',]+\]|\{[^\r\n{}"',]+\})[ \t]+\S/.test(source);
        if (!bracketTag) return { error: 'incomplete' };
    }

    const lines = input.replace(/^\uFEFF/, '').split(/\r?\n/).filter(line => line.trim());
    if (/^(?:[\w-]+:[ \t]|[\w-]+:$|-\s)/m.test(source)) {
        try {
            const result = parseStructured(parseYaml(source, { maxAliasCount: 0 }));
            if (result.error !== 'noRecords') return result;
            const plain = parseLines(lines);
            return plain.teams ? plain : result;
        } catch {
            return { error: 'unknownFormat' };
        }
    }

    return parseLines(lines);
}
