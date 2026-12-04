import { parseTeamText } from './parseTeamText';

const owls = { name: 'Blue Owls', ip: '192.0.2.7' };
const foxes = { name: 'Red Foxes', ip: '2001:db8::8' };
const unnamed = [
    { name: 'team_1', ip: owls.ip },
    { name: 'team_2', ip: foxes.ip },
];

const examples: Array<[string, string, ReturnType<typeof parseTeamText>]> = [
    ['empty input', '   ', { teams: [] }],
    ['JSON array', '[{"name":"Blue Owls","ip":"192.0.2.7"}]', { teams: [owls] }],
    ['SaarCTF object', '{"7":{"name":"Blue Owls","vulnbox":"192.0.2.7"}}', { teams: [owls] }],
    ['RuCTF teams dictionary', '{"teams":{"7":{"name":"Blue Owls","host":"192.0.2.7"}}}', { teams: [owls] }],
    ['HackerDom scoreboard array', '{"value":{"scoreboard":[{"name":"Blue Owls","host":"192.0.2.7"}]}}', { teams: [owls] }],
    ['ForcAD envelope', '{"data":{"teams":[{"id":7,"name":"Blue Owls","ip":"192.0.2.7","active":true}]}}', { teams: [owls] }],
    ['ForcAD YAML', 'teams:\n  - ip: 192.0.2.7\n    name: Blue Owls', { teams: [owls] }],
    ['EnoEngine object', '{"teams":[{"name":"Blue Owls","address":"192.0.2.7","teamSubnet":"192.0.2.0/24"}]}', { teams: [owls] }],
    ['unknown JSON field names', '{"participants":[{"a":"Blue Owls","b":"192.0.2.7","c":900}]}', { teams: [owls] }],
    ['names as JSON keys', '{"Blue Owls":"192.0.2.7","Red Foxes":"2001:db8::8"}', { teams: [owls, foxes] }],
    ['address-only JSON array', '["192.0.2.7","2001:db8::8"]', { teams: unnamed }],
    ['EnoWars line list', '192.0.2.7\r\n\r\n2001:db8::8', { teams: unnamed }],
    ['preserve existing team_N', '[{"ip":"192.0.2.7"},{"name":"team_1","ip":"2001:db8::8"}]', {
        teams: [{ ...unnamed[0], name: 'team_2' }, { ...unnamed[1], name: 'team_1' }],
    }],
    ['truncated JSON envelope', '{"data":{"teams":[{"name":"Blue Owls","ip":"192.0.2.7"}', { teams: [owls] }],
    ['JSON object fragment', '"name":"Blue Owls","ip":"192.0.2.7",', { teams: [owls] }],
    ['truncated JSON record', '[{"name":"Blue Owls","ip":"192.0.2.7"},{"name":"Red', { error: 'incomplete' }],
    ['JSON record cut after a nested value', '{"teams":[{"name":"Blue Owls","ip":"192.0.2.7","metadata":[]', { error: 'incomplete' }],
    ['CSV with quoted comma', 'Team,IP\n"Blue, Owls",192.0.2.7', { teams: [{ ...owls, name: 'Blue, Owls' }] }],
    ['TSV with an empty name', 'Team\tIP\nBlue Owls\t192.0.2.7\n\t2001:db8::8', {
        teams: [owls, { ...foxes, name: 'team_1' }],
    }],
    ['semicolon table', 'Team;IP\nBlue Owls;192.0.2.7\nRed Foxes;2001:db8::8', { teams: [owls, foxes] }],
    ['Markdown table', '| Team | IP |\n| --- | :---: |\n| Blue Owls | 192.0.2.7 |', { teams: [owls] }],
    ['space between name and address', 'Blue Owls 192.0.2.7\nRed Foxes 2001:db8::8', { teams: [owls, foxes] }],
    ['multiple spaces within a name', 'Blue  Owls   192.0.2.7', { teams: [{ ...owls, name: 'Blue  Owls' }] }],
    ['header words within a name', 'Team IP 192.0.2.7', { teams: [{ ...owls, name: 'Team IP' }] }],
    ['space between address and name', '192.0.2.7 Blue Owls\n2001:db8::8 Red Foxes', { teams: [owls, foxes] }],
    ['space table with a header', 'Team IP\nBlue Owls 192.0.2.7\nRed Foxes 2001:db8::8', { teams: [owls, foxes] }],
    ['space table with an address-first header', 'IP Team\n192.0.2.7 Blue Owls', { teams: [owls] }],
    ['space table with an empty name', 'Team IP\n192.0.2.7', { teams: unnamed.slice(0, 1) }],
    ['space table with only a header', 'Team IP', { error: 'noRecords' }],
    ['space table with compound headings and scores', 'Rank Team Name IP Address Score\n1 Blue Owls 192.0.2.7 900\n2 Red Foxes 2001:db8::8 880', { teams: [owls, foxes] }],
    ['aligned spaces without headings', '1   Blue Owls   192.0.2.7   900\n2   Red Foxes   2001:db8::8   880', { teams: [owls, foxes] }],
    ['space table rejects the whole paste after a bad address', 'Team IP\nBlue Owls 192.0.2.7\nRed Foxes 999.0.2.8', { error: 'invalidAddress' }],
    ['two addresses in a text row', 'Blue Owls 192.0.2.7 2001:db8::8', { error: 'ambiguous' }],
    ['no column boundary', 'BlueOwls192.0.2.7', { error: 'unknownFormat' }],
    ['one invalid JSON address rejects the entire list', '[{"name":"Blue Owls","ip":"192.0.2.7"},{"name":"Red Foxes","ip":"999.0.2.8"}]', { error: 'invalidAddress' }],
    ['ambiguous address fields', '{"name":"Blue Owls","ip":"192.0.2.7","host":"192.0.2.8"}', { error: 'ambiguous' }],
    ['hostname instead of IP', '{"teams":{"7":{"name":"Blue Owls","host":"owls.example.test"}}}', { error: 'invalidAddress' }],
    ['network instead of IP', '{"name":"Blue Owls","ip":"192.0.2.0/24"}', { error: 'invalidAddress' }],
    ['FAUST numeric IDs', '{"teams":[123,456]}', { error: 'invalidAddress' }],
];

test.each(examples)('%s', (_description, input, expected) => {
    expect(parseTeamText(input)).toEqual(expected);
});

const unicodeTeams = [
    { name: 'Ёжики из Тьмы', ip: '192.0.2.11' },
    { name: '攻防・龍組', ip: '192.0.2.12' },
    { name: '🐉 👩‍💻 — cafe\u0301 & «Ё»', ip: '2001:db8::13' },
    { name: 'Byte "Shift"\\[試験] <tag>', ip: '192.0.2.14' },
];

test('preserves Unicode and escaped punctuation in JSON values', () => {
    expect(parseTeamText(JSON.stringify({ teams: unicodeTeams }))).toEqual({ teams: unicodeTeams });
});

test('preserves Unicode and punctuation in JSON object keys', () => {
    const roster = Object.fromEntries(unicodeTeams.map(({ name, ip }) => [name, ip]));
    expect(parseTeamText(JSON.stringify(roster))).toEqual({ teams: unicodeTeams });
});

const namesWithPunctuation: Array<[string, string, string]> = [
    ['quoted CSV', 'Team,IP\n"Команда, 龍 | ""Ёж"" 🐉",192.0.2.7', 'Команда, 龍 | "Ёж" 🐉'],
    ['TSV with literal quotes', 'Team\tIP\nСовы "龍" 🦉\t192.0.2.7', 'Совы "龍" 🦉'],
    ['plain text with comma, pipe and quotes', 'Совы, 龍 | "Ёж" 🦉 192.0.2.7', 'Совы, 龍 | "Ёж" 🦉'],
    ['plain text with colon', 'SIGSEGV: 龍 🐉 192.0.2.7', 'SIGSEGV: 龍 🐉'],
    ['plain text with leading bracket', '[龍組] Ёж 🐉 192.0.2.7', '[龍組] Ёж 🐉'],
    ['plain text with leading number tag', '[404] Совы 192.0.2.7', '[404] Совы'],
    ['space table preserves ideographic space', 'Team IP\n赤い　龍 192.0.2.7', '赤い　龍'],
    ['YAML with a quoted name', 'teams:\n  - name: \'Ёж: 龍 | "Shift" 🐉\'\n    ip: 192.0.2.7', 'Ёж: 龍 | "Shift" 🐉'],
];

test.each(namesWithPunctuation)('preserves the full name in %s', (_description, input, name) => {
    expect(parseTeamText(input)).toEqual({ teams: [{ name, ip: '192.0.2.7' }] });
});
