// A list of belongings brought in from a CSV file (plan/design-home-auto.md §6.5, §13 BelongingImport; screen/HomeAndAuto/Belongings/Import.xml and Imported.xml): the file is read, its columns are
// said to be this or that, every row is looked at, and what is clear is added by Mantle's store#Belonging, one by one, so that a row that is refused stops no other.
//
// Who may add belongings in the household in use may bring some in; the steps ask it, and Mantle asks it again for each thing. What a thing cost is taken from who may see that, and is no column for
// anybody else. Nothing is looked up outside.
//
// A thing that came from a file keeps in its operationKey which row it was: by the row's number in the old list, where a column has one, and by all that the row says. A row that is in the
// household already adds nothing and changes nothing, whoever brings the file again, as somebody may have put right here what the file still has wrong.
//
// Between the steps the file and what was chosen are in the user's own folder for this household, one file at a time. Its text goes as soon as the things are added. CC0 plus patent grant.
const lib = ec.resource.script("component://mr-mantle/service/mantle/ledger/EntityLib.js")
const {text, unique} = ec.resource.script("component://framework/service/org/moqui/ScriptLib.js")
const calls = ec.resource.script("component://framework/service/org/moqui/admin/AdminCalls.js")
const belongings = ec.resource.script("component://mr-mantle/service/mantle/product/BelongingAccess.js")
const meters = ec.resource.script("component://mr-mantle/service/mantle/product/BelongingMeters.js")
const access = ec.resource.script("component://mr-mantle/service/mantle/Access.js")
const {says, list, part, ofPage, tree, pathOf, counted} = ec.resource.script(
    "component://mr-home/service/ironstone/home/PlacePages.js"
)
const pages = ec.resource.script("component://mr-home/service/ironstone/home/BelongingPages.js")
const numbers = ec.resource.script("component://mr-home/service/ironstone/home/TypedNumbers.js")
const csv = () => ec.resource.script("component://mr-mantle/service/mantle/product/CatalogCsv.js")
const BELONGINGS = "mantle.product.BelongingServices."
const PLACES = "mantle.facility.PlaceServices."
const L = words => ec.l10n.localize(words)
const here = () => ec.context.get("householdPartyId")
const [MOST_BYTES, MOST_ROWS, MOST_COLUMNS] = [2 * 1024 * 1024, 1000, 100]
// what the user may do is asked anew by each step
const fail = (words, values = {}) => ec.message.addError(says(words, values))
const mayImport = () => !!here() && [belongings.VIEW, belongings.EDIT].every(permission => access.hasIn(permission, here()))
const seesValue = () => access.hasIn("HOUSEHOLD_VALUE_VIEW", here())
const mayMakePlaces = () => access.hasIn("FACILITY_EDIT", here())
const sha = words => ec.resource.digestText(words, "sha256")

// ===== what a column can be =====
// name: [title, what such a column is often called]
const TARGETS = {
    assetName: ["Name", "name item thing title itemname article object"],
    place: ["Place##Home", "place location room area locationname"],
    box: ["Box##Home", "box container bin crate boxnumber"],
    kind: ["Kind", "kind category type class"],
    whose: ["Whose", "whose belongsto owner person"],
    itemCount: ["How many##Belonging", "howmany quantity qty count number pieces"],
    manufacturerName: ["Maker", "maker manufacturer brand make"],
    modelName: ["Model##Belonging", "model modelname modelnumber modelno"],
    modelYear: ["Year##Model", "year modelyear"],
    serialNumber: ["Serial number", "serial serialnumber serialno sn"],
    shopBarcode: ["Barcode of the shop", "barcode upc ean gtin"],
    licensePlate: ["License plate", "plate licenseplate licenceplate registration registrationnumber"],
    vin: ["Vehicle number (VIN)", "vin vehicleidentificationnumber chassisnumber"],
    acquiredDate: ["Bought on", "boughton bought purchasedate datepurchased purchased dateofpurchase acquired acquireddate"],
    acquiredFromName: ["Bought from", "boughtfrom purchasefrom purchasedfrom seller shop store vendor retailer"],
    acquireCost: ["What it cost", "cost price purchaseprice paid amount whatitcost"],
    acquireCostUomId: ["Currency", "currency currencycode"],
    warrantyThruDate: ["Warranty until", "warranty warrantyuntil warrantyexpires warrantyend warrantyexpiration"],
    comments: ["Notes", "notes note comments comment description remarks details"],
    reference: ["Its number in the old list", "id reference ref importref assetid itemid recordid"]
}
const OF_PRICE = ["acquireCost", "acquireCostUomId"]
const targets = () => Object.keys(TARGETS).filter(name => seesValue() || !OF_PRICE.includes(name))
// A name of a column or a word of a list, as it is compared: no case, accents, signs or blanks
const key = words =>
    text(words)
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]/gu, "")
// The columns that are known by their names: {name of the field: column}, each column once
function guessed(headers) {
    const keys = headers.map(key)
    const mapping = {}
    const taken = new Set()
    // what the pages call it goes before what others do
    for (const wordsOf of [
        name => [key(L(TARGETS[name][0])), key(TARGETS[name][0].split("##")[0])],
        name => TARGETS[name][1].split(" ")
    ])
        for (const name of targets()) {
            if (mapping[name] !== undefined) continue
            const at = wordsOf(name)
                .map(words => keys.indexOf(words))
                .find(found => found >= 0 && !taken.has(found))
            if (at === undefined) continue
            mapping[name] = at
            taken.add(at)
        }
    return mapping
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
    const [characterSet] = CHARSETS[chosen] || (isWide || validUtf8(bytes) ? CHARSETS.UTF8 : CHARSETS.WESTERN)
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
// A text in quotes that goes on for longer than this was never closed
const MOST_QUOTED = 20000
const MOST_UNCLOSED = 50
// The lines of a CSV that say something: {lines: [{rowNumber, cells}], isOver}. rowNumber is that of a spreadsheet. A quote that is never closed, as in 24" wide, is a sign like any other, so that one
// such line takes no others with it
function linesOf(source) {
    const named = /^sep=(.)\r?\n/i.exec(source)
    const start = named ? named[0].length : 0
    const separator = named ? named[1] : separatorOf(source.slice(0, 20000).split(/\r?\n|\r/, 1)[0])
    const lines = []
    let [cells, cell, rowNumber, unclosed] = [[], "", named ? 2 : 1, 0]
    // where the quote opened, or -1
    let opened = -1
    const literal = new Set()
    const endCell = () => {
        cells.push(cell)
        cell = ""
    }
    const endLine = () => {
        endCell()
        if (cells.some(each => each.trim())) lines.push({rowNumber, cells})
        rowNumber++
        cells = []
    }
    for (let at = start; at <= source.length && lines.length <= MOST_ROWS + 1; at++) {
        const sign = source[at]
        if (opened >= 0) {
            if (sign === '"' && source[at + 1] === '"') {
                cell += '"'
                at++
            } else if (sign === '"') opened = -1
            else if (sign === undefined || cell.length > MOST_QUOTED) {
                // back to where it opened
                if (++unclosed > MOST_UNCLOSED) return {lines: [], isBroken: true}
                literal.add(opened)
                at = opened - 1
                opened = -1
                cell = ""
            } else cell += sign
        } else if (sign === '"' && !cell.trim() && !literal.has(at)) {
            opened = at
            cell = ""
        } else if (sign === separator) endCell()
        else if (sign === "\n" || sign === "\r") {
            if (sign === "\r" && source[at + 1] === "\n") at++
            endLine()
        } else if (sign !== undefined) cell += sign
    }
    if (cell || cells.length) endLine()
    return {lines, isOver: lines.length > MOST_ROWS + 1}
}
// {headers, rowList: [{rowNumber, cells}]} of a text, or null where it is refused. An apostrophe that an export put before a sign by which a spreadsheet would count is taken off: what is read is
// text and counts nothing, here or later
function tableOf(source) {
    const {lines, isOver, isBroken} = linesOf(source)
    if (isBroken) return void fail("The file cannot be read: too many of its quotes are not closed.")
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

// ===== what is kept between the steps =====
// One for each person and household, in the person's own folder. An address names it (importId), so that a page of an earlier one is told so. A terminal goes from step to step without what an answer
// names, and means the one that is there
const folder = () => `dbresource://ironstone/HomeBelongingImport/${here()}/${ec.user.userId}`
// The files are the user's own by their place, whatever they may do with other resources
function unchecked(body) {
    const wasOn = !ec.artifactExecution.disableAuthz()
    try {
        return body()
    } finally {
        if (wasOn) ec.artifactExecution.enableAuthz()
    }
}
const fileAt = name => ec.resource.getLocationReference(`${folder()}/${name}`)
const removeFile = name => {
    const file = fileAt(name)
    if (file.getExists()) file.delete()
}
// The import that the page is of, or null
function kept(importId) {
    if (!mayImport()) return null
    return unchecked(() => {
        const found = fileAt("import.json")
        const draft = found.getExists() ? JSON.parse(found.getText() || "{}") : {}
        return draft.importId && [draft.importId, ""].includes(text(importId)) ? draft : null
    })
}
const keep = draft => unchecked(() => void fileAt("import.json").putText(JSON.stringify(draft)))
const sourceOf = () => unchecked(() => (fileAt("source.csv").getExists() ? String(fileAt("source.csv").getText() ?? "") : ""))
const START = "Choose the file first."
const gone = () => void fail("That is not there any more. Choose the file again.")

// ===== step 1: the file =====
function fileForm(importId) {
    if (!mayImport()) return {failure: L("You may not change the household's belongings")}
    const draft = kept(importId)
    const isHere = !!draft && !draft.result
    return {
        nowText: isHere
            ? says("Now: ${file}, with ${count} rows. Go on, or choose another file.", {
                  file: draft.fileName,
                  count: draft.rowCount
              })
            : null,
        charsetOptions: charsetOptions(),
        values: {importId: isHere ? draft.importId : "", characterSet: isHere ? draft.characterSet : ""},
        limitText: says("Up to ${rows} rows and ${size} MB.", {rows: MOST_ROWS, size: 2})
    }
}
// listText: the lines themselves, as somebody copies them from a spreadsheet, or has them in a terminal
function saveFile({importId, listFile, listText, characterSet}) {
    if (!mayImport()) return void fail("You may not change the household's belongings")
    const before = kept(importId)
    const hasFile = !!listFile && Number(listFile.size) > 0
    if (!hasFile && !text(listText)) {
        if (before && !before.result) return {importId: before.importId}
        return void fail(START)
    }
    const source = hasFile ? textOf(listFile, text(characterSet)) : pasted(listText)
    if (source == null || ec.message.hasError()) return null
    const table = tableOf(source)
    if (!table) return null
    const mapping = guessed(table.headers)
    const draft = {
        importId: ec.user.randomString(20),
        fileName: hasFile ? text(listFile.getName()).split(/[\\/]/).pop().slice(0, 100) : L("What was pasted"),
        characterSet: text(characterSet),
        rowCount: table.rowList.length,
        mapping,
        currencyUomId: seesValue() ? usualCurrency(table, mapping) : "",
        ...waysOf(table, mapping)
    }
    unchecked(() => {
        removeFile("import.json")
        fileAt("source.csv").putText(source)
    })
    keep(draft)
    return {importId: draft.importId}
}

// The file and what was chosen for it go. What was added stays
function forget(importId) {
    if (!kept(importId)) return
    unchecked(() => {
        removeFile("source.csv")
        removeFile("import.json")
    })
}

// ===== how numbers and days are written =====
// by words, as a drop-down takes a comma for what stands between several values
const DECIMALS = {point: [".", "1,234.50"], comma: [",", "1.234,50"]}
const DAYS = {dmy: "Day, month, year: 31/12/2026", mdy: "Month, day, year: 12/31/2026"}
const DATES = ["acquiredDate", "warrantyThruDate"]
const PARTED = /^(\d{1,2})[./ -]+(\d{1,2})[./ -]+(\d{4}|\d{2})\b/
// What the file itself says of it, and else the user's language: {decimal, dayOrder}
function waysOf({rowList}, mapping) {
    const valuesOf = name =>
        mapping[name] === undefined ? [] : rowList.map(({cells}) => text(cells[mapping[name]])).filter(Boolean)
    const has = (values, pattern) => values.some(value => pattern.test(value))
    const prices = valuesOf("acquireCost")
    const [commas, points] = [has(prices, /\d,\d{1,2}(\D|$)/), has(prices, /\d\.\d{1,2}(\D|$)/)]
    const parted = DATES.flatMap(valuesOf)
        .map(value => PARTED.exec(value))
        .filter(Boolean)
    const [dayFirst, monthFirst] = [1, 2].map(at => parted.some(found => Number(found[at]) > 12))
    return {
        decimal: (commas !== points ? commas : numbers.decimalSign() === ",") ? "comma" : "point",
        dayOrder: dayFirst !== monthFirst ? (dayFirst ? "dmy" : "mdy") : isAmerican() ? "mdy" : "dmy"
    }
}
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

// The currency that the household counts in, or that the sign beside the first price says where only one has it
const SIGNS = {"€": "EUR", "£": "GBP"}
function usualCurrency({rowList}, {acquireCost}) {
    const known = part(BELONGINGS + "find#Belongings", ofPage({pageSize: 1})).out?.newPriceUomId
    const first = acquireCost === undefined ? "" : rowList.map(({cells}) => text(cells[acquireCost])).find(Boolean) || ""
    return known || SIGNS[first[0]] || SIGNS[first.slice(-1)] || (isAmerican() && first[0] === "$" ? "USD" : "")
}
const isAmerican = () => /^en(_US|$)/.test(text(ec.user.locale).replace("-", "_"))

// ===== step 2: the columns =====
const isColumn = (at, headers) => /^\d{1,3}$/.test(text(at)) && Number(at) < headers.length
function columnsForm(importId) {
    const draft = kept(importId)
    const table = draft && !draft.result ? tableOf(sourceOf()) : null
    if (!table) return {failure: L(START)}
    const {headers, rowList} = table
    const samples = headers.map((_, at) => {
        const some = unique(rowList.map(({cells}) => text(cells[at])))
        return some
            .slice(0, 2)
            .map(each => (each.length > 24 ? each.slice(0, 23) + "…" : each))
            .join(", ")
    })
    return {
        seesValue: seesValue(),
        columnOptions: headers.map((header, at) => ({
            key: String(at),
            text: samples[at] ? `${header} (${samples[at]})` : header
        })),
        decimalOptions: Object.entries(DECIMALS).map(([id, [, words]]) => ({key: id, text: words})),
        dayOptions: Object.entries(DAYS).map(([order, words]) => ({key: order, text: L(words)})),
        currencyOptions: seesValue() ? pages.currencies(draft.currencyUomId).filter(row => row.key) : [],
        fileText: says("${file}: ${count} rows", {file: draft.fileName, count: rowList.length}),
        values: {
            importId: draft.importId,
            decimal: draft.decimal,
            dayOrder: draft.dayOrder,
            fileCurrencyUomId: draft.currencyUomId || "",
            ...Object.fromEntries(
                Object.keys(TARGETS).map(name => [
                    "of_" + name,
                    draft.mapping[name] === undefined ? "" : String(draft.mapping[name])
                ])
            )
        }
    }
}
// columns: {name of the field: column}, as the form has them
function saveColumns({importId, columns, decimal, dayOrder, currencyUomId}) {
    const draft = kept(importId)
    const table = draft && !draft.result ? tableOf(sourceOf()) : null
    if (!table) return ec.message.hasError() ? undefined : gone()
    const mapping = Object.fromEntries(
        targets()
            .filter(name => isColumn(columns[name], table.headers))
            .map(name => [name, Number(columns[name])])
    )
    if (mapping.assetName === undefined) return void fail("Say which column has the names of the things.")
    if (mapping.acquireCost !== undefined && mapping.acquireCostUomId === undefined && !text(currencyUomId))
        return void fail("Say in which currency the prices are.")
    keep({
        ...draft,
        mapping,
        decimal: Object.hasOwn(DECIMALS, text(decimal)) ? text(decimal) : draft.decimal,
        dayOrder: Object.hasOwn(DAYS, text(dayOrder)) ? text(dayOrder) : draft.dayOrder,
        currencyUomId: seesValue() ? text(currencyUomId) : ""
    })
}

// ===== what the household has =====
// Places by the words of a file: "Garage", or "House / Garage" where several have the name. {row}, {several} or {}
function placeFinder() {
    const {placeList} = tree()
    const byId = new Map(placeList.map(row => [row.facilityId, row]))
    const above = row => {
        const names = []
        for (let at = byId.get(row.parentFacilityId); at && names.length < 20; at = byId.get(at.parentFacilityId))
            names.push(key(at.placeName))
        return names
    }
    const byName = new Map()
    for (const row of placeList) byName.set(key(row.placeName), (byName.get(key(row.placeName)) || []).concat(row))
    // those of the names before it that are around it, from the inside out
    const isIn = (row, outer) => {
        const names = above(row)
        let from = 0
        return outer.every(name => {
            const at = names.indexOf(name, from)
            from = at + 1
            return at >= 0
        })
    }
    function find(words) {
        const names = partsOf(words).map(key)
        const whole = byName.get(key(words)) || []
        const last =
            names.length > 1 && !whole.length
                ? (byName.get(names[names.length - 1]) || []).filter(row => isIn(row, names.slice(0, -1).reverse()))
                : whole
        if (last.length > 1) return {several: last.map(row => pathOf(row, placeList)).slice(0, 4)}
        // one that is not there yet, in one of several of a name
        const outer = !last.length && names.length > 1 ? find(partsOf(words).slice(0, -1).join(" / ")) : {}
        return outer.several ? outer : {row: last[0]}
    }
    const isInside = (facilityId, outerId) => {
        for (let at = byId.get(facilityId), count = 0; at && count < 20; at = byId.get(at.parentFacilityId), count++)
            if (at.facilityId === outerId) return true
        return false
    }
    return {find, isInside, homes: placeList.filter(row => !row.depth)}
}
const partsOf = words =>
    text(words)
        .split(/\s*[/\\>›»·]\s*/)
        .filter(Boolean)
// Boxes by their number or their name: {row}, {several} or {}. "Box 12" is 12
function boxFinder() {
    const boxList = list(part(BELONGINGS + "find#Boxes", ofPage({pageNoLimit: "true"})).out?.boxList)
    const by = name => {
        const found = new Map()
        for (const row of boxList) if (row[name]) found.set(key(row[name]), (found.get(key(row[name])) || []).concat(row))
        return found
    }
    const [numbered, called] = [by("boxNumber"), by("boxName")]
    return words => {
        const found = [numbered.get(key(words)), called.get(key(words)), numbered.get(key(bare(words)))].find(Boolean) || []
        return found.length > 1 ? {several: found.length} : {row: found[0]}
    }
}
// Without the word Box before it
function bare(words) {
    const said = text(words)
    const before = [L("Box##Home"), "Box"].find(word => said.toLowerCase().startsWith(word.toLowerCase() + " "))
    return before ? said.slice(before.length + 1).trim() : said
}
// What came from a file before: the rows by their numbers and by what they say
function importedBefore() {
    const rows = Array.from(
        belongings
            .things(here())
            .condition("operationKey", "like", "import:%")
            .selectField("assetId,operationKey")
            .useCache(false)
            .list()
    )
    const [byNumber, byWords] = [new Map(), new Map()]
    for (const row of rows) {
        const [, number, ...words] = row.operationKey.split(":")
        if (number) byNumber.set(number, row)
        byWords.set(words.join(":"), row)
    }
    return ({number, words}) => (number && byNumber.get(number)) || byWords.get(words) || null
}

// ===== every row looked at =====
const LONGEST = {
    assetName: 255,
    serialNumber: 255,
    manufacturerName: 255,
    modelName: 255,
    acquiredFromName: 255,
    shopBarcode: 100,
    licensePlate: 100,
    vin: 100,
    comments: 3900
}
const FOR_LIFE = ["lifetime", "forlife", "life", "forever", "unlimited"]
// {rowList, missing: {places, boxes}} of the file as it was mapped. A row is {rowNumber, cells, name, values (for store#Belonging), place, box, missingPlace, missingBox, number, words, state, problems, notes}:
// state add, there (it is in the household already), waits (its place or box is not there yet) or left, for what is said in problems. A note says what is added otherwise than the file has it
function looked(draft, table) {
    const {mapping} = draft
    const places = placeFinder()
    const boxOf = boxFinder()
    const before = importedBefore()
    const kinds = new Map(
        pages.kindOptions().flatMap(row => [
            [singular(key(row.text)), row.key],
            [singular(key(lib.find("moqui.basic.Enumeration", {enumId: row.key}).useCache(true).one()?.description)), row.key]
        ])
    )
    const people = pages.peopleOptions()
    const uoms = new Set(seesValue() ? pages.currencies().map(row => row.key) : [])
    const seen = new Map()
    const numbersSeen = new Map()
    const missing = {places: new Map(), boxes: new Map()}
    const rowList = table.rowList.map(row => {
        const cell = name => (mapping[name] === undefined ? "" : text(row.cells[mapping[name]]))
        const [problems, notes, values] = [[], [], {}]
        const wrong = (words, more) => void problems.push(says(words, more))
        const out = {rowNumber: row.rowNumber, cells: row.cells, name: cell("assetName"), values, problems, notes}
        // which row it is
        const said = sha(row.cells.join("\u001f")).slice(0, 40)
        seen.set(said, (seen.get(said) || 0) + 1)
        out.words = said + ":" + seen.get(said)
        out.number = cell("reference") ? sha(cell("reference")).slice(0, 40) : ""
        if (before(out)) return {...out, state: "there"}
        if (out.number && numbersSeen.has(out.number))
            wrong("Row ${row} has the same number, ${number}", {row: numbersSeen.get(out.number), number: cell("reference")})
        else if (out.number) numbersSeen.set(out.number, row.rowNumber)
        // what it is
        if (!out.name) wrong("It has no name")
        for (const [name, most] of Object.entries(LONGEST)) {
            const value = cell(name)
            if (!value) continue
            if (value.length > most)
                wrong("“${column}” is too long. It may have ${count} letters", {column: L(TARGETS[name][0]), count: most})
            else values[name] = value
        }
        if (cell("kind")) {
            values.classEnumId = kinds.get(singular(key(cell("kind"))))
            if (!values.classEnumId) notes.push(says("There is no kind “${kind}”, so it gets none", {kind: cell("kind")}))
        }
        // of a vehicle alone, and nothing else says that this is one
        const ofVehicle = ["licensePlate", "vin"].filter(name => values[name])
        if (ofVehicle.length && !meters.isVehicle(values.classEnumId))
            wrong("It has a plate or a vehicle number, and its kind is no vehicle. Give its kind, such as Car")
        if (cell("whose")) {
            const whose = people.filter(each => key(each.text) === key(cell("whose")))
            const byFirst = whose.length ? whose : people.filter(each => key(each.text.split(" ")[0]) === key(cell("whose")))
            if (byFirst.length === 1) values.whosePartyId = byFirst[0].key
            else notes.push(says("Nobody of the household is “${name}”, so it is not said whose it is", {name: cell("whose")}))
        }
        const wholeOf = (name, [low, high], words) => {
            if (!cell(name)) return
            const number = Number(numbers.plain(cell(name), DECIMALS[draft.decimal][0]) ?? NaN)
            if (Number.isInteger(number) && number >= low && number <= high) values[name] = String(number)
            else wrong(words, {typed: cell(name)})
        }
        wholeOf("itemCount", [1, 99999], "“${typed}” does not say how many there are")
        if (/^\d{4}$/.test(cell("modelYear")) && Number(cell("modelYear")) >= 1000) values.modelYear = cell("modelYear")
        else if (cell("modelYear")) wrong("“${typed}” is no year", {typed: cell("modelYear")})
        // days and money
        for (const name of DATES) {
            if (!cell(name)) continue
            const isForLife = name === "warrantyThruDate" && [...FOR_LIFE, key(L("For life"))].includes(key(cell(name)))
            const day = isForLife ? null : dayOf(cell(name), draft.dayOrder)
            if (isForLife) values.warrantyForLife = "Y"
            else if (day) values[name] = day
            else wrong("“${typed}” under ${column} is no day", {typed: cell(name), column: L(TARGETS[name][0])})
        }
        if (cell("acquireCost") && seesValue()) {
            const named = cell("acquireCostUomId").toUpperCase() || draft.currencyUomId
            const price = priceOf(cell("acquireCost"), DECIMALS[draft.decimal][0], named)
            if (!price) wrong("“${typed}” is not clear as what it cost", {typed: cell("acquireCost")})
            else if (!price.uomId) wrong("It is not said in which currency “${typed}” is", {typed: cell("acquireCost")})
            else if (!uoms.has(price.uomId)) wrong("“${typed}” is no currency. Write it like USD or EUR", {typed: price.uomId})
            else if (!isMoney(price)) wrong("“${typed}” is not clear as what it cost", {typed: cell("acquireCost")})
            else Object.assign(values, {acquireCost: price.amount, acquireCostUomId: price.uomId})
        }
        // where it is
        const [placeWords, boxWords] = [cell("place"), cell("box")]
        const place = placeWords ? places.find(placeWords) : {}
        const box = boxWords ? boxOf(boxWords) : {}
        if (place.several)
            wrong("Several places are called “${place}”: ${places}. Write which one, as House / Cellar", {
                place: placeWords,
                places: place.several.join("; ")
            })
        if (box.several) wrong("Several boxes are called “${box}”. Write the number of the box", {box: boxWords})
        if (box.row && placeWords && !place.several && !(place.row && places.isInside(box.row.facilityId, place.row.facilityId)))
            wrong("“${box}” stands at ${place}, and not where this row says", {
                box: pages.boxText(box.row),
                place: box.row.placeName
            })
        out.place = place.row?.facilityId || null
        out.box = box.row?.containerId || null
        if (!problems.length && placeWords && !place.row) out.missingPlace = placeWords
        if (!problems.length && boxWords && !box.row) out.missingBox = boxWords
        for (const [kind, words] of [
            ["places", out.missingPlace],
            ["boxes", out.missingBox]
        ])
            if (words && !missing[kind].has(key(words))) missing[kind].set(key(words), words)
        return {...out, state: problems.length ? "left" : out.missingPlace || out.missingBox ? "waits" : "add"}
    })
    return {
        rowList,
        missing: {places: Array.from(missing.places.values()), boxes: Array.from(missing.boxes.values())},
        homes: places.homes
    }
}
const singular = word => word.replace(/s$/, "")
function isMoney({amount, uomId}) {
    try {
        const value = toDecimal(amount)
        return value.compare(0) >= 0 && value.eq(ec.l10n.roundCurrency(value, uomId))
    } catch (_) {
        return false
    }
}

// ===== step 3: what will be done =====
const SHOWN = 100
const STATES = {
    add: "Will be added##Belonging",
    there: "Here already##Belonging",
    waits: "No such place or box",
    left: "Left out"
}
const ORDER = ["left", "waits", "add", "there"]
// What becomes of a row whose place or box is not there: left out, until the person says so
const [LEAVE, MAKE, WITHOUT] = ["leave", "make", "without"]
function checkForm(importId) {
    const draft = kept(importId)
    if (!draft || draft.result) return {failure: L(START)}
    if (draft.mapping.assetName === undefined) return {failure: L("Say first which column has the names of the things.")}
    const table = tableOf(sourceOf())
    if (!table) return {failure: L(START)}
    const {rowList, missing, homes} = looked(draft, table)
    const countOf = state => rowList.filter(row => row.state === state).length
    const waysFor = (kind, mayMake) => [
        {key: LEAVE, text: L("Leave those rows out")},
        ...(mayMake ? [{key: MAKE, text: L(kind === "places" ? "Make these places" : "Make these boxes")}] : []),
        {key: WITHOUT, text: L(kind === "places" ? "Add the things without a place" : "Add the things without a box")}
    ]
    const some = names => names.slice(0, 12).join(", ") + (names.length > 12 ? ", …" : "")
    const ordered = ORDER.flatMap(state => rowList.filter(row => row.state === state))
    const addCount = countOf("add")
    return {
        countList: [
            counted(addCount, ["Nothing new will be added.", "1 thing will be added.", "${count} things will be added."]),
            counted(countOf("waits"), [
                null,
                "1 row names a place or a box that is not here yet.",
                "${count} rows name a place or a box that is not here yet."
            ]),
            counted(countOf("there"), [
                null,
                "1 is here already from an earlier time, and stays as it is now.",
                "${count} are here already from an earlier time, and stay as they are now."
            ]),
            counted(countOf("left"), [
                null,
                "1 row will be left out. What is wrong with it stands beside it.",
                "${count} rows will be left out. What is wrong with each stands beside it."
            ])
        ]
            .filter(Boolean)
            .map(words => ({words})),
        hasWork: addCount + countOf("waits") > 0,
        missingPlacesText: missing.places.length
            ? says("These places are not here yet: ${names}", {
                  names: some(missing.places.map(words => partsOf(words).join(" · ")))
              })
            : null,
        missingBoxesText: missing.boxes.length
            ? says("These boxes are not here yet: ${names}", {names: some(missing.boxes)})
            : null,
        mayMakePlaces: mayMakePlaces(),
        placeWays: waysFor("places", mayMakePlaces() && homes.length > 0),
        boxWays: waysFor("boxes", true),
        homeOptions: homes.map(row => ({key: row.facilityId, text: row.placeName})),
        values: {importId: draft.importId, newPlaces: LEAVE, newBoxes: LEAVE, newPlacesIn: homes[0]?.facilityId || ""},
        rowList: ordered.slice(0, SHOWN).map(row => ({
            rowNumber: row.rowNumber,
            name: row.name || "–",
            whereText: [cellOf(row, draft, "place"), cellOf(row, draft, "box")].filter(Boolean).join(" · "),
            stateText: L(STATES[row.state]),
            stateColor: {add: "positive", there: "grey-7", waits: "warning", left: "negative"}[row.state],
            whyText: [...row.problems, ...row.notes].join(". ")
        })),
        moreText:
            ordered.length > SHOWN
                ? says("These are ${shown} of ${count} rows, those with something wrong first.", {
                      shown: SHOWN,
                      count: ordered.length
                  })
                : null
    }
}
const cellOf = (row, {mapping}, name) => (mapping[name] === undefined ? "" : text(row.cells[mapping[name]]))

// ===== the things are added =====
// One act of Mantle's in a transaction of its own: {out} or {failure}, as no row takes another with it
const act = (name, parameters) => calls.read(name, ofPage(parameters), L("It could not be added"))
// The missing places, one by one and each in the one that is named before it, or in the home that was chosen. Answers {find(words): facilityId, or null}
function makePlaces(names, homeId) {
    const made = new Map()
    for (const words of names) {
        let parentFacilityId = homeId
        let path = ""
        for (const name of partsOf(words)) {
            path += "/" + key(name)
            if (!made.has(path)) {
                const there = placeFinder().find(
                    partsOf(words)
                        .slice(0, path.split("/").length - 1)
                        .join(" / ")
                ).row
                const {out, failure} = there
                    ? {out: {addedList: [there]}}
                    : act(PLACES + "add#Places", {parentFacilityId, placeList: [{placeName: name}]})
                made.set(path, {facilityId: [...list(out?.addedList), ...list(out?.thereList)][0]?.facilityId || null, failure})
            }
            const {facilityId} = made.get(path)
            if (!facilityId) break
            parentFacilityId = facilityId
        }
    }
    const pathKey = words =>
        partsOf(words)
            .map(name => "/" + key(name))
            .join("")
    return words => made.get(pathKey(words)) || {}
}
// The missing boxes, each where the first row that names it says. A name that is a number is the number of the box
function makeBoxes(rows, placeOf) {
    const made = new Map()
    const labels = ec.resource.script("component://mr-home/service/ironstone/home/BelongingLabels.js")
    for (const row of rows) {
        const words = row.missingBox
        const facilityId = placeOf(row)
        if (!words || (made.has(key(words)) && (made.get(key(words)).containerId || !facilityId))) continue
        if (!facilityId) {
            made.set(key(words), {failure: says("There is no box “${box}”, and no row says where it stands", {box: words})})
            continue
        }
        const number = bare(words)
        const isNumber = /^\d{1,9}$/.test(number)
        const next = isNumber
            ? number
            : labels.nextNumber(part(BELONGINGS + "find#Boxes", ofPage({pageSize: 1})).out?.nextBoxNumber)
        const {out, failure} = act(BELONGINGS + "store#Box", {facilityId, boxNumber: next, boxName: isNumber ? null : words})
        made.set(key(words), {containerId: out?.containerId || null, facilityId, failure})
    }
    return words => made.get(key(words)) || {}
}
function add({importId, newPlaces, newPlacesIn, newBoxes}) {
    const draft = kept(importId)
    if (!draft) return gone()
    // the answer of the first press was lost: what it did is shown
    if (draft.result) return
    // pressed twice: the second would say that all was there already
    if (Date.now() - Number(draft.addingSince || 0) < 10 * 60000)
        return void fail("They are being added already. Open this page again in a minute.")
    const table = tableOf(sourceOf())
    if (!table) return ec.message.hasError() ? undefined : gone()
    keep({...draft, addingSince: Date.now()})
    const {rowList, missing, homes} = looked(draft, table)
    const home = homes.find(row => row.facilityId === text(newPlacesIn)) || homes[0]
    const made = newPlaces === MAKE && mayMakePlaces() && home ? makePlaces(missing.places, home.facilityId) : () => ({})
    const placeOf = row => row.place || (row.missingPlace && made(row.missingPlace).facilityId) || null
    const waiting = rowList.filter(row => row.state === "waits")
    const boxes = newBoxes === MAKE ? makeBoxes(waiting, placeOf) : () => ({})
    const [addedList, leftList] = [[], rowList.filter(row => row.state === "left")]
    let thereCount = rowList.filter(row => row.state === "there").length
    const leave = (row, why) => void leftList.push({...row, problems: [why]})
    for (const row of rowList) {
        if (!["add", "waits"].includes(row.state)) continue
        const facilityId = placeOf(row)
        if (row.missingPlace && !facilityId && newPlaces !== WITHOUT) {
            leave(row, made(row.missingPlace).failure || says("There is no place “${place}”", {place: row.missingPlace}))
            continue
        }
        const box = row.missingBox ? boxes(row.missingBox) : {containerId: row.box}
        if (row.missingBox && !box.containerId && newBoxes !== WITHOUT) {
            leave(row, box.failure || says("There is no box “${box}”", {box: row.missingBox}))
            continue
        }
        if (row.missingBox && box.containerId && facilityId && box.facilityId !== facilityId) {
            leave(row, says("The box “${box}” stands where another row says, and not where this one does", {box: row.missingBox}))
            continue
        }
        const where = box.containerId ? {containerId: box.containerId} : facilityId ? {facilityId} : {}
        const {out, failure} = act(BELONGINGS + "store#Belonging", {
            ...row.values,
            ...where,
            operationKey: `import:${row.number}:${row.words}`
        })
        if (failure) leave(row, failure)
        else if (out.alreadyApplied) thereCount++
        else addedList.push(out.assetId)
    }
    keep({
        ...{importId: draft.importId, fileName: draft.fileName, mapping: {}},
        headers: table.headers,
        result: {
            ...{addedList, thereCount},
            leftList: leftList
                .sort((a, b) => a.rowNumber - b.rowNumber)
                .map(({rowNumber, cells, name, problems}) => ({rowNumber, cells, name, why: problems.join(". ")}))
        }
    })
    // from here on it is the household's, and the file is the person's own
    unchecked(() => removeFile("source.csv"))
}

// ===== what was done (Imported.xml) =====
function done(importId) {
    const draft = kept(importId)
    if (!draft?.result) return {failure: L(START)}
    const {addedList, thereCount, leftList, takenBack} = draft.result
    const stillHere = addedList.length
    return {
        fileName: draft.fileName,
        countList: [
            counted(addedList.length, [
                takenBack ? null : "Nothing was added.",
                "1 thing is added.",
                "${count} things are added."
            ]),
            counted(thereCount, [
                null,
                "1 was here already, and is as it was.",
                "${count} were here already, and are as they were."
            ]),
            counted(leftList.length, [null, "1 row was left out.", "${count} rows were left out."]),
            counted(takenBack, [null, "1 thing was taken back.", "${count} things were taken back."])
        ]
            .filter(Boolean)
            .map(words => ({words})),
        mayTakeBack: stillHere > 0,
        takeBackText:
            stillHere === 1
                ? L("Take it back? It is deleted.")
                : says("Take back all ${count}? They are deleted.", {count: stillHere}),
        hasLeft: leftList.length > 0,
        leftList: leftList.slice(0, SHOWN).map(({rowNumber, name, why}) => ({rowNumber, name: name || "–", why})),
        moreText:
            leftList.length > SHOWN
                ? says("These are ${shown} of ${count} rows. The file has them all.", {shown: SHOWN, count: leftList.length})
                : null
    }
}
// The rows that were left out as they were in the file, with why, to put right and bring in again
function sendLeft(importId) {
    const draft = kept(importId)
    if (!draft?.result?.leftList.length) return ec.web.sendError(404, L("That is not available"))
    const {cell} = csv()
    const lines = [
        [...draft.headers, L("Why it was left out")],
        ...draft.result.leftList.map(({cells, why}) => [...draft.headers.map((_, at) => cells[at] ?? ""), why])
    ]
    ec.web.sendTextResponse(
        "\ufeff" + lines.map(row => row.map(cell).join(",")).join("\r\n") + "\r\n",
        "text/csv",
        "left-out.csv"
    )
}
// Each thing as AddBelonging takes one back: who added it, within a day, while nobody else has changed it and nothing is about it. The others stay, and so do places and boxes
function takeBack(importId) {
    const draft = kept(importId)
    if (!draft?.result) return gone()
    const stays = []
    let count = 0
    for (const assetId of draft.result.addedList) {
        // one that is not there has been taken back by itself
        const {failure} = act(BELONGINGS + "delete#Belonging", {assetId})
        if (!failure) count++
        else if (part(BELONGINGS + "get#Belonging", ofPage({assetId})).out?.belonging) stays.push(assetId)
    }
    keep({...draft, result: {...draft.result, addedList: stays, takenBack: (draft.result.takenBack || 0) + count}})
    if (stays.length)
        ec.message.addMessage(
            counted(stays.length, [
                null,
                "1 thing stays: somebody has changed it since, or something is about it already, or it was added more than a day ago.",
                "${count} things stay: somebody has changed them since, or something is about them already, or they were added more than a day ago."
            ]),
            "warning"
        )
    else ec.message.addMessage(L("All of it is taken back"), "success")
}

;({
    ...{fileForm, saveFile, columnsForm, saveColumns, forget, checkForm, add, done, sendLeft, takeBack},
    ...{linesOf, tableOf, guessed, dayOf, priceOf, TARGETS, MOST_ROWS}
})
