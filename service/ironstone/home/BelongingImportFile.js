// How a list in a CSV file is read, for BelongingImport.js: its bytes as text, its lines and cells, and days and amounts as others write them. Nothing here knows of a household, and nothing is
// written. CC0 plus patent grant.
const lib = ec.resource.script("component://mr-mantle/service/mantle/ledger/EntityLib.js")
const {text} = ec.resource.script("component://framework/service/org/moqui/ScriptLib.js")
const {says} = ec.resource.script("component://mr-home/service/ironstone/home/PlacePages.js")
const numbers = ec.resource.script("component://mr-home/service/ironstone/home/TypedNumbers.js")
const csv = () => ec.resource.script("component://mr-mantle/service/mantle/product/CatalogCsv.js")
const L = words => ec.l10n.localize(words)
const [MOST_BYTES, MOST_ROWS, MOST_COLUMNS] = [2 * 1024 * 1024, 1000, 100]
const fail = (words, values = {}) => ec.message.addError(says(words, values))

// ===== words as they are compared =====
// No case, accents, signs or blanks. An accent is left out of Latin letters alone: in other scripts such a mark makes another letter, as in ガ and カ, й and и, or a vowel
const key = words =>
    text(words)
        .normalize("NFKD")
        .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
        .normalize("NFC")
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}]/gu, "")
// As it is written but for case and blanks
const exact = words => text(words).normalize("NFC").replace(/\s+/g, " ").toLowerCase()
// The same for a name that has no letters
const nameKey = words => key(words) || exact(words)
// Rows by their words: what reads the same goes before what is the same without its accents and signs. {of(words): rows, add(row)}
function indexed(rows, wordsOf) {
    const [read, like] = [new Map(), new Map()]
    const keep = (found, name, row) => void (name && found.set(name, (found.get(name) || []).concat(row)))
    const add = row => {
        keep(read, exact(wordsOf(row)), row)
        keep(like, key(wordsOf(row)), row)
    }
    rows.forEach(add)
    return {add, of: words => read.get(exact(words)) || like.get(key(words)) || []}
}

// ===== the file =====
const CHARSETS = {
    UTF8: ["UTF-8", "UTF-8, as most programs write it"],
    WESTERN: ["WINDOWS-1252", "Windows, Western Europe and America"],
    CENTRAL: ["WINDOWS-1250", "Windows, Central Europe"],
    CYRILLIC: ["WINDOWS-1251", "Windows, Cyrillic"],
    MAC: ["MACINTOSH", "An older Mac"],
    UTF16: ["UTF-16", "UTF-16"]
}
const charsetOptions = () => [
    {key: "", text: L("Find out from the file")},
    ...Object.entries(CHARSETS).map(([id, [, words]]) => ({key: id, text: L(words)}))
]
const TOO_LARGE = "That file is too large. It may have ${size} MB. Split it, and bring in the parts."
const NO_CSV = "Choose a CSV file. A program for spreadsheets saves one by Save as or Export."
// UTF-16 that does not say so at its start: every second byte of the letters of most lists is empty. Which one says the order
function wideOf(bytes) {
    const most = Math.min(bytes.length - (bytes.length % 2), 2000)
    const empty = [0, 0]
    for (let at = 0; at < most; at++) if (!bytes[at]) empty[at % 2]++
    const [first, second] = empty
    if (Math.max(first, second) < most / 8 || Math.min(first, second) > most / 50) return null
    return [second > first ? "UTF-16LE" : "UTF-16BE"]
}
// The text of an upload, or null where it is refused. Where nothing is chosen, what is no UTF-8 is taken for what Windows wrote
function textOf(file, chosen) {
    if (Number(file.size) > MOST_BYTES) return void fail(TOO_LARGE, {size: 2})
    const stream = file.getInputStream()
    let bytes
    try {
        bytes = stream.readAllBytes()
    } finally {
        stream.close()
    }
    const begins = signs => signs.every((sign, at) => (bytes[at] & 255) === sign)
    const isWide = begins([255, 254]) || begins([254, 255])
    const {validUtf8} = ec.resource.script("component://framework/service/org/moqui/admin/DataTransferLib.js")
    const [characterSet] =
        CHARSETS[chosen] || (isWide ? CHARSETS.UTF8 : wideOf(bytes)) || (validUtf8(bytes) ? CHARSETS.UTF8 : CHARSETS.WESTERN)
    // a spreadsheet or another archive
    const words = begins([80, 75, 3, 4])
        ? null
        : ec.service
              .sync()
              .name("mantle.party.ContactImportServices.read#ContactFileText")
              .parameters({contactFile: file, characterSet})
              .call()?.text
    if (ec.message.hasError()) return null
    // no list has these signs, and a picture, a PDF and a spreadsheet do
    if (words == null || /[\u0000-\u0008\u000e-\u001f]/.test(words)) return void fail(NO_CSV)
    return String(words)
}
const pasted = words => (words.length > MOST_BYTES ? void fail(TOO_LARGE, {size: 2}) : String(words))
// What stands between the cells: what the line with the names has most of, outside of quotes
function separatorOf(line) {
    const outside = line.replace(/"[^"]*"/g, "")
    return [",", ";", "\t", "|"].map(sign => [sign, outside.split(sign).length]).sort((a, b) => b[1] - a[1])[0][0]
}
// No cell is longer. A text in quotes that goes on for longer was never closed
const MOST_LETTERS = 20000
const MOST_UNCLOSED = 50
// The lines of a CSV that say something: {lines: [{rowNumber, cells}], isOver, isBroken, longRow}. rowNumber is that of a spreadsheet. A quote that is never closed, as in 24" wide, is a sign like any
// other, so that one such line takes no others with it. It goes from one sign that counts to the next, so that a file that is all one cell is read at once too
function linesOf(source) {
    const named = /^sep=(.)\r?\n/i.exec(source)
    const separator = named ? named[1] : separatorOf(source.slice(0, MOST_LETTERS).split(/\r?\n|\r/, 1)[0])
    const counts = new RegExp(`[\\r\\n${separator.replace(/[\\\]^-]/g, "\\$&")}]`, "g")
    const lines = []
    let [cells, rowNumber, unclosed, at] = [[], named ? 2 : 1, 0, named ? named[0].length : 0]
    // where quotes do not count, as they are not closed
    const literal = new Set()
    // The cell in quotes that begins at from: {cell, next}, or null where it is not closed
    const quoted = from => {
        let cell = ""
        for (let start = from + 1; ; ) {
            const end = source.indexOf('"', start)
            if (end < 0 || end - from > MOST_LETTERS) return null
            cell += source.slice(start, end)
            if (source[end + 1] !== '"') return {cell, next: end + 1}
            cell += '"'
            start = end + 2
        }
    }
    while (at <= source.length && lines.length <= MOST_ROWS + 1) {
        let cell = ""
        let from = at
        while (source[from] === " ") from++
        if (source[from] === '"' && !literal.has(from)) {
            const found = quoted(from)
            if (!found) {
                if (++unclosed > MOST_UNCLOSED) return {lines: [], isBroken: true}
                literal.add(from)
                continue
            }
            cell = found.cell
            at = found.next
        }
        counts.lastIndex = at
        const end = counts.exec(source)?.index ?? source.length
        cell += source.slice(at, end)
        if (cell.length > MOST_LETTERS) return {lines: [], longRow: rowNumber}
        cells.push(cell)
        at = end + 1
        if (source[end] === separator) continue
        if (cells.some(each => each.trim())) lines.push({rowNumber, cells})
        rowNumber++
        cells = []
        if (source[end] === "\r" && source[end + 1] === "\n") at++
    }
    return {lines, isOver: lines.length > MOST_ROWS + 1}
}
// {headers, rowList: [{rowNumber, cells}]} of a text, or null where it is refused. An apostrophe that an export put before a sign by which a spreadsheet would count is taken off: what is read is
// text and counts nothing, here or later
function tableOf(source) {
    const {lines, isOver, isBroken, longRow} = linesOf(source)
    if (isBroken) return void fail("The file cannot be read: too many of its quotes are not closed.")
    if (longRow)
        return void fail("Row ${row} has a cell with more than ${count} letters. Shorten it.", {
            row: longRow,
            count: MOST_LETTERS
        })
    if (isOver)
        return void fail("That file has too many rows. It may have ${count}. Split it, and bring in the parts.", {
            count: MOST_ROWS
        })
    if (lines.length < 2)
        return void fail("The file needs a first line with the names of its columns, and under it a line for each thing.")
    const {unguarded} = csv()
    const [first, ...rest] = lines
    if (first.cells.length > MOST_COLUMNS)
        return void fail("That file has too many columns. It may have ${count}.", {count: MOST_COLUMNS})
    const headers = first.cells.map(
        (each, at) => unguarded(each).trim().slice(0, 100) || says("Column ${number}", {number: at + 1})
    )
    return {
        headers,
        rowList: rest.map(({rowNumber, cells}) => ({
            rowNumber,
            cells: cells.slice(0, headers.length).map(each => unguarded(each).trim())
        }))
    }
}

// ===== days and amounts =====
const PARTED = /^(\d{1,2})[./ -]+(\d{1,2})[./ -]+(\d{4}|\d{2})\b/
// A day of the file as yyyy-MM-dd, or null. What comes after it, as a time, does not count
function dayOf(value, dayOrder) {
    const words = text(value)
    const whole = /^(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?!\d)/.exec(words)
    const parted = whole ? null : PARTED.exec(words)
    if (!whole && !parted) return null
    const [first, second] = parted ? [parted[1], parted[2]] : []
    const [year, month, day] = whole ? whole.slice(1) : [parted[3], ...(dayOrder === "mdy" ? [first, second] : [second, first])]
    const full = year.length === 2 ? (Number(year) < 70 ? "20" : "19") + year : year
    const said = [full, month.padStart(2, "0"), day.padStart(2, "0")].join("-")
    try {
        return lib.addDays(said, 0) === said ? said : null
    } catch (_) {
        return null
    }
}
// {amount, uomId} of what something cost, or null. A sign or a code beside the number is that of the currency, or the amount is not clear
function priceOf(value, decimal, uomId) {
    const words = text(value).replace(/(\d)['’](?=\d{3})/g, "$1")
    const code = /^([A-Z]{3})\s*(?=[\d-])|(?<=\d)\s*([A-Z]{3})$/.exec(words)
    const said = code ? code[1] || code[2] : uomId
    let rest = code ? words.replace(code[0], "") : words
    const sign = /[^\d.,'’\s\u00a0\u202f-]+/.exec(rest)?.[0]
    if (sign) {
        const own = said ? ec.l10n.formatCurrency(1, said).replace(/[\d.,\s\u00a0\u202f]/g, "") : ""
        if (sign !== own && !(own.endsWith("$") && sign === "$")) return null
        rest = rest.replace(sign, "")
    }
    const amount = numbers.plain(rest.trim(), decimal)
    if (!amount) return null
    return {amount, uomId: said}
}

function isMoney({amount, uomId}) {
    try {
        const value = toDecimal(amount)
        return value.compare(0) >= 0 && value.eq(ec.l10n.roundCurrency(value, uomId))
    } catch (_) {
        return false
    }
}

;({
    ...{key, exact, nameKey, indexed, charsetOptions, textOf, pasted, linesOf, tableOf, PARTED, dayOf, priceOf, isMoney},
    ...{MOST_ROWS, MOST_COLUMNS}
})
