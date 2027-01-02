// A list of belongings brought in from a CSV file (plan/design-home-auto.md §6.5, §13 BelongingImport; screen/HomeAndAuto/Belongings/Import.xml and Imported.xml): the file is read, its columns are
// said to be this or that, every row is looked at, and what is clear is added by Mantle's store#Belonging, one by one, so that a row that is refused stops no other.
//
// Who may add belongings in the household in use may bring some in; the steps ask it, and Mantle asks it again for each thing. What a thing cost is taken from who may see that, and is no column for
// anybody else. Nothing is looked up outside.
//
// A row that is in the household already, from a list before (BelongingImportMatch.js), adds nothing and changes nothing, whoever brings the list again, as somebody may have put right here what the
// file still has wrong. One that may be there is left out until the person says otherwise.
//
// An import is a record of the user's own (ironstone.home.BelongingImport), which no page shows anybody else: the text of the file until its things are added, what was chosen, and then the rows that
// were left out. Each thing is added in a transaction of its own, in which it is written down as the import's (BelongingImportThing), so that after a break it is known what there is: another press
// goes on from there, and stops a run that still goes. The job clean_BelongingImports deletes what is a week old. CC0 plus patent grant.
const lib = ec.resource.script("component://mr-mantle/service/mantle/ledger/EntityLib.js")
const {text, unique} = ec.resource.script("component://framework/service/org/moqui/ScriptLib.js")
const calls = ec.resource.script("component://framework/service/org/moqui/admin/AdminCalls.js")
const belongings = ec.resource.script("component://mr-mantle/service/mantle/product/BelongingAccess.js")
const meters = ec.resource.script("component://mr-mantle/service/mantle/product/BelongingMeters.js")
const access = ec.resource.script("component://mr-mantle/service/mantle/Access.js")
const zones = ec.resource.script("component://mr-mantle/service/mantle/party/TimeZones.js")
const {says, list, part, ofPage, tree, pathOf, counted, todayHere} = ec.resource.script(
    "component://mr-home/service/ironstone/home/PlacePages.js"
)
const pages = ec.resource.script("component://mr-home/service/ironstone/home/BelongingPages.js")
const numbers = ec.resource.script("component://mr-home/service/ironstone/home/TypedNumbers.js")
const files = ec.resource.script("component://mr-home/service/ironstone/home/BelongingImportFile.js")
const {key, exact, nameKey, indexed, textOf, pasted, tableOf, charsetOptions, PARTED, dayOf, priceOf, isMoney, MOST_ROWS} = files
const {drop, isOld, thingsOf, IMPORT} = ec.resource.script("component://mr-home/service/ironstone/home/BelongingImportRun.js")
const {signOf, match} = ec.resource.script("component://mr-home/service/ironstone/home/BelongingImportMatch.js")
const csv = () => ec.resource.script("component://mr-mantle/service/mantle/product/CatalogCsv.js")
const BELONGINGS = "mantle.product.BelongingServices."
const L = words => ec.l10n.localize(words)
const SERVICES = "ironstone.home.BelongingImportServices."
// of the page, or of the request in a service
const here = () => ec.context.get("householdPartyId") || access.household()
// what the user may do is asked anew by each step
const fail = (words, values = {}) => ec.message.addError(says(words, values))
const mayImport = () => !!here() && [belongings.VIEW, belongings.EDIT].every(permission => access.hasIn(permission, here()))
const seesValue = () => access.hasIn("HOUSEHOLD_VALUE_VIEW", here())
const mayMakePlaces = () => access.hasIn("FACILITY_EDIT", here())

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

// ===== what is kept of an import =====
const ownOf = importId =>
    lib.find(IMPORT, {organizationPartyId: here(), userId: ec.user.userId, ...(text(importId) ? {importId: text(importId)} : {})})
// The user's own import that the page is of: its record, draft (what was chosen) and result (of one that is done), or null. With no id the last one, as a terminal goes from step to step without what an
// answer names. isBegun: things were added, or are being added now
function kept(importId) {
    if (!mayImport()) return null
    const [row] = Array.from(ownOf(importId).orderBy("-createdDate,-importId").limit(1).useCache(false).list())
    if (!row || isOld(row)) return null
    return {
        ...{
            importId: row.importId,
            fileName: row.fileName,
            rowCount: Number(row.rowCount),
            runKey: row.runKey,
            source: row.sourceText
        },
        touchedDate: row.lastUpdatedStamp,
        ...{isBegun: !!row.runKey && !row.finishedDate, isDone: !!row.finishedDate},
        draft: JSON.parse(row.draftText || "{}"),
        result: row.resultText ? JSON.parse(row.resultText) : null
    }
}
// One whose rows are still to be looked at
function open(importId) {
    const found = kept(importId)
    return found && !found.isBegun && !found.isDone ? found : null
}
const fileAndRows = (file, count) => says(count === 1 ? "${file}, 1 row" : "${file}, ${count} rows", {file, count})
const START = "Choose the file first."
const gone = () => void fail("That is not there any more. Choose the file again.")

// ===== step 1: the file =====
function fileForm(importId) {
    if (!mayImport()) return {failure: L("You may not change the household's belongings")}
    const found = open(importId)
    // the last one that was added, or began to be, for as long as it is kept
    const [last] = Array.from(
        ownOf().condition("runKey", "is-not-null", null).orderBy("-createdDate").limit(1).useCache(false).list()
    )
    const lastWords = last?.finishedDate ? "Brought in last: ${file}" : "Not all of it is added yet: ${file}"
    return {
        nowText: found
            ? says("Now: ${file}. Go on with it, or choose another file.", {file: fileAndRows(found.fileName, found.rowCount)})
            : null,
        lastText: last && !isOld(last) ? says(lastWords, {file: last.fileName}) : null,
        lastId: last?.importId || null,
        charsetOptions: charsetOptions(),
        values: {importId: found ? found.importId : "", characterSet: found ? found.draft.characterSet : ""},
        limitText: says("Up to ${rows} rows and ${size} MB.", {rows: MOST_ROWS, size: 2})
    }
}
// listText: the lines themselves, as somebody copies them from a spreadsheet, or has them in a terminal
function saveFile({importId, listFile, listText, characterSet}) {
    if (!mayImport()) return void fail("You may not change the household's belongings")
    const before = open(importId)
    const hasFile = !!listFile && Number(listFile.size) > 0
    if (!hasFile && !text(listText)) return before ? {importId: before.importId} : void fail(START)
    const source = hasFile ? textOf(listFile, text(characterSet)) : pasted(listText)
    if (source == null || ec.message.hasError()) return null
    const table = tableOf(source)
    if (!table) return null
    const mapping = guessed(table.headers)
    // one file at a time is looked at. What an earlier one has added can be taken back still
    for (const row of Array.from(ownOf().useCache(false).list()))
        if (isOld(row) || (!row.runKey && !row.finishedDate)) drop(row.importId)
    const made = {
        importId: ec.user.randomString(20),
        ...{organizationPartyId: here(), userId: ec.user.userId},
        fileName: hasFile ? text(listFile.getName()).split(/[\\/]/).pop().slice(0, 100) : L("What was pasted"),
        rowCount: table.rowList.length,
        sourceText: source,
        draftText: JSON.stringify({
            characterSet: text(characterSet),
            mapping,
            currencyUomId: seesValue() ? usualCurrency(table, mapping) : "",
            ...waysOf(table, mapping)
        })
    }
    lib.uncheckedCall("create#" + IMPORT, made)
    return {importId: made.importId}
}

// The file, what was chosen for it and the rows that were left out go. What was added stays
function forget(importId) {
    const found = kept(importId)
    if (found) drop(found.importId)
}

// ===== how numbers and days are written =====
// by words, as a drop-down takes a comma for what stands between several values
const DECIMALS = {point: [".", "1,234.50"], comma: [",", "1.234,50"]}
const DAYS = {dmy: "Day, month, year: 31/12/2026", mdy: "Month, day, year: 12/31/2026"}
const DATES = ["acquiredDate", "warrantyThruDate"]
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
    const found = open(importId)
    const table = found ? tableOf(found.source) : null
    if (!table) return {failure: L(START)}
    const {draft} = found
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
        fileText: fileAndRows(found.fileName, rowList.length),
        values: {
            importId: found.importId,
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
    const found = open(importId)
    const table = found ? tableOf(found.source) : null
    if (!table) return ec.message.hasError() ? undefined : gone()
    const {draft} = found
    const mapping = Object.fromEntries(
        targets()
            .filter(name => isColumn(columns[name], table.headers))
            .map(name => [name, Number(columns[name])])
    )
    if (mapping.assetName === undefined) return void fail("Say which column has the names of the things.")
    if (mapping.acquireCost !== undefined && mapping.acquireCostUomId === undefined && !text(currencyUomId))
        return void fail("Say in which currency the prices are.")
    const draftText = JSON.stringify({
        ...draft,
        mapping,
        decimal: Object.hasOwn(DECIMALS, text(decimal)) ? text(decimal) : draft.decimal,
        dayOrder: Object.hasOwn(DAYS, text(dayOrder)) ? text(dayOrder) : draft.dayOrder,
        currencyUomId: seesValue() ? text(currencyUomId) : ""
    })
    lib.uncheckedCall("update#" + IMPORT, {importId: found.importId, draftText})
}

// ===== what the household has =====
// Places by the words of a file: "Garage", or "House / Garage" where several have the name. {row}, {several} or {}
function placeFinder() {
    const placeList = tree().placeList.slice()
    const byId = new Map(placeList.map(row => [row.facilityId, row]))
    const above = row => {
        const names = []
        for (let at = byId.get(row.parentFacilityId); at && names.length < 20; at = byId.get(at.parentFacilityId))
            names.push(nameKey(at.placeName))
        return names
    }
    const named = indexed(placeList, row => row.placeName)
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
        const names = partsOf(words)
        const isPath = names.length > 1
        // the whole may be one name too, as TV/Stereo is
        const whole = named.of(words).filter(row => !isPath || exact(row.placeName) === exact(words))
        const inTurn = () => named.of(names.at(-1)).filter(row => isIn(row, names.slice(0, -1).map(nameKey).reverse()))
        const last = whole.length || !isPath ? whole : inTurn()
        if (last.length > 1) return {several: last.map(row => pathOf(row, placeList)).slice(0, 4)}
        // one that is not there yet, in one of several of a name
        const outer = !last.length && isPath ? find(names.slice(0, -1).join(" / ")) : {}
        return outer.several ? outer : {row: last[0]}
    }
    const isInside = (facilityId, outerId) => {
        for (let at = byId.get(facilityId), count = 0; at && count < 20; at = byId.get(at.parentFacilityId), count++)
            if (at.facilityId === outerId) return true
        return false
    }
    // one that was made meanwhile
    const take = row => {
        placeList.push(row)
        byId.set(row.facilityId, row)
        named.add(row)
    }
    return {find, isInside, take, homes: placeList.filter(row => !row.depth)}
}
const partsOf = words =>
    text(words)
        .split(/\s*[/\\>›»·]\s*/)
        .filter(Boolean)
// "Shed / Loft" is a loft in a shed, and "Shed Loft" is one place
const pathKey = words => partsOf(words).map(nameKey).join("/")
// Boxes by their number or their name: {row}, {several} or {}. "Box 12" is 12
function boxFinder() {
    const boxList = list(part(BELONGINGS + "find#Boxes", ofPage({pageNoLimit: "true"})).out?.boxList)
    const [numbered, called] = ["boxNumber", "boxName"].map(name => indexed(boxList, row => row[name]))
    return words => {
        const found = [numbered.of(words), called.of(words), numbered.of(bare(words))].find(rows => rows.length) || []
        return found.length > 1 ? {several: found.length} : {row: found[0]}
    }
}
// Without the word Box before it
function bare(words) {
    const said = text(words)
    const before = [L("Box##Home"), "Box"].find(word => said.toLowerCase().startsWith(word.toLowerCase() + " "))
    return before ? said.slice(before.length + 1).trim() : said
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
// What a dash says: nothing
const isDash = words => /^[-–—]+$/.test(words)
// {rowList, places, homes} of the file as it was mapped, without the rows that are things of this import already. A row is {rowNumber, cells, name, values (for store#Belonging), place, box, missingPlace,
// missingBox, operationKey, found, state, problems, notes}: state add, there (it is in the household already), like (it may be), waits (its place or box is not there yet) or left, for what is said in
// problems. A note says what is added otherwise than the file has it
function looked({importId, draft}, table) {
    const mapping = Object.fromEntries(targets().map(name => [name, draft.mapping[name]]))
    const added = thingsOf(importId)
    const addedRows = new Set(added.map(row => Number(row.rowNumber)))
    const places = placeFinder()
    const boxOf = boxFinder()
    const cellsOf = row => name => {
        const words = mapping[name] === undefined ? "" : text(row.cells[mapping[name]])
        return name !== "assetName" && isDash(words) ? "" : words
    }
    const rows = table.rowList
        .filter(row => !addedRows.has(row.rowNumber))
        .map(row => ({...row, cell: cellsOf(row), sign: signOf(cellsOf(row))}))
    match(
        rows.filter(row => row.cell("assetName")),
        here(),
        added.map(row => row.assetId)
    )
    const kinds = new Map(
        pages.kindOptions().flatMap(row => [
            [singular(key(row.text)), row.key],
            [singular(key(lib.find("moqui.basic.Enumeration", {enumId: row.key}).useCache(true).one()?.description)), row.key]
        ])
    )
    const people = pages.peopleOptions()
    const uoms = new Set(seesValue() ? pages.currencies().map(row => row.key) : [])
    const numbersSeen = new Map()
    const rowList = rows.map(({rowNumber, cells, cell, sign, found, operationKey}) => {
        const [problems, notes, values] = [[], [], {}]
        const wrong = (words, more) => void problems.push(says(words, more))
        const note = (words, more) => void notes.push(says(words, more))
        const out = {rowNumber, cells, name: cell("assetName"), values, problems, notes, found, operationKey}
        // which one it is
        if (found?.kind === "there") {
            if (found.thing.isGone) note("It is no longer the household's")
            return {...out, state: "there"}
        }
        const name = found && found.thing.assetName
        if (found?.kind === "like")
            note("It looks like “${name}”, added from a list on ${day}", {name, day: dayAdded(found.thing)})
        if (found?.kind === "number") note("Number ${number} is already “${name}”", {number: cell("reference"), name})
        if (sign.number) {
            // the rows of a number by their names
            const seen = numbersSeen.get(sign.number) || new Map()
            const same = seen.get(sign.name)
            const before = same || seen.values().next().value
            if (before)
                (same ? wrong : note)("Row ${row} has the same number, ${number}", {row: before, number: cell("reference")})
            if (!same) numbersSeen.set(sign.number, seen.set(sign.name, rowNumber))
        }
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
        const ready = found?.kind === "like" ? "like" : out.missingPlace || out.missingBox ? "waits" : "add"
        return {...out, state: problems.length ? "left" : ready}
    })
    return {rowList, places}
}
// The places or boxes that these rows name and that are not there, each once
const missingOf = (rows, name, keyOf) =>
    Array.from(new Map(rows.filter(row => row[name]).map(row => [keyOf(row[name]), row[name]])).values())
const singular = word => word.replace(/s$/, "")
const dayAdded = ({receivedDate}) => {
    const chores = ec.resource.script("component://mr-home/service/ironstone/home/Chores.js")
    return receivedDate ? chores.dateText(zones.dayIn(receivedDate, belongings.zoneOf(here())), todayHere()) : "–"
}
// ===== step 3: what will be done =====
const SHOWN = 100
const STATES = {
    add: ["Will be added##Belonging", "positive"],
    like: ["May be here already", "warning"],
    there: ["Here already##Belonging", "grey-7"],
    waits: ["No such place or box", "warning"],
    left: ["Left out", "negative"]
}
const ORDER = ["left", "waits", "like", "add", "there"]
// What becomes of a row whose place or box is not there: left out, until the person says so
const [LEAVE, MAKE, WITHOUT] = ["leave", "make", "without"]
const ALL = "all"
// The thing that a row is, or may be. That of another name with the same number is no such thing, and is named in why
const hereAs = ({found}) =>
    found && found.kind !== "number"
        ? {foundId: found.thing.assetId, foundName: found.thing.assetName}
        : {foundId: null, foundName: ""}
// Rows to choose from, as the choices of a drop-down
const rowOptions = rows => [
    ...(rows.length > 1 ? [{key: ALL, text: L("All of them##Rows")}] : []),
    ...rows.map(({rowNumber, name}) => ({key: String(rowNumber), text: says("Row ${row}: ${name}", {row: rowNumber, name})}))
]
function checkForm(importId) {
    const found = open(importId)
    if (!found) return {failure: L(START)}
    if (found.draft.mapping.assetName === undefined) return {failure: L("Say first which column has the names of the things.")}
    const table = tableOf(found.source)
    if (!table) return {failure: L(START)}
    const {
        rowList,
        places: {homes}
    } = looked(found, table)
    const of = state => rowList.filter(row => row.state === state)
    const countOf = state => of(state).length
    const unsure = [...of("waits"), ...of("like")]
    const missing = {
        places: missingOf(unsure, "missingPlace", pathKey),
        boxes: missingOf(unsure, "missingBox", nameKey)
    }
    const waysFor = (kind, mayMake) => [
        {key: LEAVE, text: L("Leave those rows out")},
        ...(mayMake ? [{key: MAKE, text: L(kind === "places" ? "Make these places" : "Make these boxes")}] : []),
        {key: WITHOUT, text: L(kind === "places" ? "Add the things without a place" : "Add the things without a box")}
    ]
    const some = names => names.slice(0, 12).join(", ") + (names.length > 12 ? ", …" : "")
    // those with something to know first
    const ordered = ORDER.flatMap(state => [
        ...of(state).filter(row => row.notes.length),
        ...of(state).filter(row => !row.notes.length)
    ])
    const numbered = rowList.filter(row => ["add", "waits"].includes(row.state) && row.found?.kind === "number")
    const namesOf = rows => rows.map(row => row.name)
    const addCount = countOf("add")
    return {
        countList: [
            counted(addCount, ["Nothing new will be added.", "1 thing will be added.", "${count} things will be added."]),
            counted(countOf("waits"), [
                null,
                "1 row names a place or a box that is not here yet.",
                "${count} rows name a place or a box that is not here yet."
            ]),
            counted(countOf("like"), [
                null,
                "1 row looks like a thing that is here already. It is left out unless you choose it.",
                "${count} rows look like things that are here already. They are left out unless you choose them."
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
        hasWork: addCount + countOf("waits") + countOf("like") > 0,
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
        likeText: of("like").length ? says("These may be here already: ${names}", {names: some(namesOf(of("like")))}) : null,
        numberText: numbered.length
            ? says("These have a number that another thing has already: ${names}", {
                  names: some(namesOf(numbered))
              })
            : null,
        likeOptions: rowOptions(of("like")),
        numberOptions: rowOptions(numbered),
        values: {importId: found.importId, newPlaces: LEAVE, newBoxes: LEAVE, newPlacesIn: homes[0]?.facilityId || ""},
        rowList: ordered.slice(0, SHOWN).map(row => ({
            rowNumber: row.rowNumber,
            name: row.name || "–",
            whereText: [cellOf(row, found, "place"), cellOf(row, found, "box")].filter(Boolean).join(" · "),
            stateText: L(STATES[row.state][0]),
            stateColor: STATES[row.state][1],
            whyText: [...row.problems, ...row.notes].join(". "),
            ...hereAs(row)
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
const cellOf = (row, {draft: {mapping}}, name) => (mapping[name] === undefined ? "" : text(row.cells[mapping[name]]))

// ===== the things are added =====
// One act of Mantle's in a transaction of its own: {out} or {failure}, as no row takes another with it
const act = (name, parameters) => calls.read(name, ofPage(parameters), L("It could not be added"))
// The missing places, each in the one that is named before it, or in the home that was chosen; those that are in the same one together. Answers {find(words): {facilityId, failure}}
const AT_ONCE = 50
function makePlaces(names, homeId, places, run) {
    const made = new Map()
    const paths = names.map(partsOf)
    for (let depth = 1; paths.some(parts => parts.length >= depth); depth++) {
        const wanted = new Map()
        for (const parts of paths.filter(each => each.length >= depth)) {
            const before = parts.slice(0, depth)
            const path = pathKey(before.join("/"))
            if (made.has(path) || wanted.has(path)) continue
            const outer = depth === 1 ? {facilityId: homeId} : made.get(pathKey(before.slice(0, -1).join("/")))
            const there = places.find(before.join(" / ")).row
            if (there || !outer.facilityId) made.set(path, there ? {facilityId: there.facilityId} : outer)
            else wanted.set(path, {path, name: before.at(-1), parentFacilityId: outer.facilityId})
        }
        const byParent = new Map()
        for (const row of wanted.values())
            byParent.set(row.parentFacilityId, (byParent.get(row.parentFacilityId) || []).concat(row))
        const make = (parentFacilityId, rows) => {
            const {out, failure} = act(SERVICES + "add#Places", {
                ...run,
                parentFacilityId,
                placeList: rows.map(row => ({placeName: row.name}))
            })
            // one that is refused takes no other with it
            if (failure && rows.length > 1) return void rows.forEach(row => make(parentFacilityId, [row]))
            const answered = [...list(out?.addedList), ...list(out?.thereList)]
            for (const {path, name} of rows) {
                const place = answered.find(each => exact(each.placeName) === exact(name))
                made.set(path, {facilityId: place?.facilityId || null, failure})
                if (place) places.take({facilityId: place.facilityId, placeName: place.placeName, parentFacilityId, depth})
            }
        }
        for (const [parentFacilityId, rows] of byParent)
            for (let from = 0; from < rows.length; from += AT_ONCE) make(parentFacilityId, rows.slice(from, from + AT_ONCE))
    }
    return words => made.get(pathKey(words)) || {}
}
// The missing boxes, each where the first row that names it says. A name that is a number is the number of the box
function makeBoxes(rows, placeOf, run) {
    const made = new Map()
    const labels = ec.resource.script("component://mr-home/service/ironstone/home/BelongingLabels.js")
    const nextNumber = () => Number(labels.nextNumber(part(BELONGINGS + "find#Boxes", ofPage({pageSize: 1})).out?.nextBoxNumber))
    let next = null
    for (const row of rows) {
        const words = row.missingBox
        const facilityId = placeOf(row)
        if (!words || (made.has(nameKey(words)) && (made.get(nameKey(words)).containerId || !facilityId))) continue
        if (!facilityId) {
            made.set(nameKey(words), {failure: says("There is no box “${box}”, and no row says where it stands", {box: words})})
            continue
        }
        const number = bare(words)
        const isNumber = /^\d{1,9}$/.test(number)
        const store = boxNumber =>
            act(SERVICES + "add#Box", {
                ...run,
                values: {facilityId, boxNumber: String(boxNumber), boxName: isNumber ? null : words}
            })
        next = next || nextNumber()
        let {out, failure} = store(isNumber ? number : next)
        // somebody made one meanwhile, or a row before it gave a box that number
        if (failure && !isNumber) {
            next = nextNumber()
            ;({out, failure} = store(next))
        }
        if (!failure && !isNumber) next++
        made.set(nameKey(words), {containerId: out?.containerId || null, facilityId, failure})
    }
    return words => made.get(nameKey(words)) || {}
}
// Adds what the rows say, or goes on with that where it was interrupted. A press while it still goes on takes the work over (BelongingImportRun.js)
function add({importId, newPlaces, newPlacesIn, newBoxes, addRows, leaveRows}) {
    const found = kept(importId)
    if (!found) return gone()
    // the answer of the first press was lost: what it did is shown
    if (found.isDone) return
    if (found.draft.mapping.assetName === undefined) return void fail("Say first which column has the names of the things.")
    const chosen = {newPlaces, newPlacesIn, newBoxes, addRows: idsOf(addRows), leaveRows: idsOf(leaveRows)}
    const own = {importId: found.importId}
    const {out: run, failure: refused} = act(SERVICES + "start#Import", {...own, choicesText: JSON.stringify(chosen)})
    if (refused) return void ec.message.addError(refused)
    if (!run.runKey) return
    const choices = JSON.parse(run.choicesText || "{}")
    const table = tableOf(found.source)
    if (!table) return
    const {rowList, places} = looked(found, table)
    const isIn = (rows, {rowNumber}) => rows.includes(ALL) || rows.includes(String(rowNumber))
    const leftList = rowList.filter(row => row.state === "left")
    let thereCount = rowList.filter(row => row.state === "there").length
    const leave = (row, why) => void leftList.push({...row, problems: [why]})
    const wanted = []
    for (const row of rowList.filter(each => ["add", "waits", "like"].includes(each.state))) {
        if (row.state === "like" && !isIn(choices.addRows, row)) leave(row, row.notes[0])
        else if (row.found?.kind === "number" && isIn(choices.leaveRows, row)) leave(row, row.notes[0])
        else wanted.push(row)
    }
    const home = places.homes.find(row => row.facilityId === text(choices.newPlacesIn)) || places.homes[0]
    const made =
        choices.newPlaces === MAKE && mayMakePlaces() && home
            ? makePlaces(missingOf(wanted, "missingPlace", pathKey), home.facilityId, places, {...own, runKey: run.runKey})
            : () => ({})
    const placeOf = row => row.place || (row.missingPlace && made(row.missingPlace).facilityId) || null
    const boxes = choices.newBoxes === MAKE ? makeBoxes(wanted, placeOf, {...own, runKey: run.runKey}) : () => ({})
    for (const row of wanted) {
        const facilityId = placeOf(row)
        if (row.missingPlace && !facilityId && choices.newPlaces !== WITHOUT) {
            leave(row, made(row.missingPlace).failure || says("There is no place “${place}”", {place: row.missingPlace}))
            continue
        }
        const box = row.missingBox ? boxes(row.missingBox) : {containerId: row.box}
        if (row.missingBox && !box.containerId && choices.newBoxes !== WITHOUT) {
            leave(row, box.failure || says("There is no box “${box}”", {box: row.missingBox}))
            continue
        }
        if (row.missingBox && box.containerId && facilityId && box.facilityId !== facilityId) {
            leave(row, says("The box “${box}” stands where another row says, and not where this one does", {box: row.missingBox}))
            continue
        }
        const where = box.containerId ? {containerId: box.containerId} : facilityId ? {facilityId} : {}
        const {out, failure} = act(SERVICES + "add#Thing", {
            ...{...own, runKey: run.runKey, rowNumber: row.rowNumber},
            values: {...row.values, ...where, operationKey: row.operationKey}
        })
        if (out?.isStopped) return
        // somebody deleted the import meanwhile
        if (failure && !kept(own.importId)) return gone()
        if (failure) leave(row, failure)
        else if (out.alreadyApplied) thereCount++
    }
    finish(own.importId, run.runKey, {
        ...{headers: table.headers, thereCount},
        leftList: leftList
            .sort((a, b) => a.rowNumber - b.rowNumber)
            .map(({rowNumber, cells, name, problems}) => ({rowNumber, cells, name, why: problems.join(". ")}))
    })
}
function finish(importId, runKey, result) {
    const {failure} = act(SERVICES + "finish#Import", {importId, runKey, resultText: JSON.stringify(result)})
    if (failure) ec.message.addError(failure)
}
const idsOf = value =>
    (Array.isArray(value)
        ? value
        : list(
              text(value)
                  .replace(/[[\]\s]/g, "")
                  .split(",")
          )
    )
        .map(text)
        .filter(Boolean)

// ===== what was done (Imported.xml) =====
// For so long after its last thing an import is taken to go on still
const PAUSE = 20000
function done(importId) {
    const found = kept(importId)
    if (!found || (!found.isDone && !found.isBegun)) return {failure: L(START)}
    const {thereCount, leftList, takenBack, isStopped} = found.result || {thereCount: 0, leftList: []}
    const things = thingsOf(found.importId)
    const addedCount = things.length
    const last = Math.max(lib.ms(found.touchedDate), ...things.map(row => lib.ms(row.addedDate)))
    const isGoing = found.isBegun && last > lib.ms(ec.user.nowTimestamp) - PAUSE
    return {
        fileName: found.fileName,
        title: L(
            found.isBegun ? "The list is not brought in yet" : isStopped ? "The list was stopped" : "The list is brought in"
        ),
        isBegun: found.isBegun,
        begunText: !found.isBegun
            ? null
            : isGoing
              ? L("The things are being added. Open this page again to see how far it came.")
              : L("It was interrupted. Go on with it: what is added already is not added again."),
        countList: [
            found.isBegun
                ? says("${count} of ${total} rows are added so far.", {count: addedCount, total: found.rowCount})
                : counted(addedCount, [
                      takenBack || isStopped ? null : "Nothing was added.",
                      "1 thing is added.",
                      "${count} things are added."
                  ]),
            counted(thereCount, [
                null,
                "1 was here already, and is as it was.",
                "${count} were here already, and are as they were."
            ]),
            counted(leftList.length, [null, "1 row was left out.", "${count} rows were left out."]),
            counted(takenBack, [null, "1 thing was taken back.", "${count} things were taken back."]),
            isStopped ? L("The other rows were not added.") : null
        ]
            .filter(Boolean)
            .map(words => ({words})),
        mayTakeBack: addedCount > 0,
        takeBackText:
            addedCount === 1
                ? L("Take it back? It is deleted, if nothing was changed since.")
                : says("Take back all ${count}? Those that nobody has changed since are deleted.", {count: addedCount}),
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
    const result = kept(importId)?.result
    if (!result?.leftList.length) return ec.web.sendError(404, L("That is not available"))
    const {cell} = csv()
    const why = L("Why it was left out")
    // the reasons of an earlier time are not sent on
    const columns = result.headers.map((header, at) => ({header, at})).filter(({header}) => key(header) !== key(why))
    const lines = [
        [...columns.map(({header}) => header), why],
        ...result.leftList.map(row => [...columns.map(({at}) => row.cells[at] ?? ""), row.why])
    ]
    ec.web.sendTextResponse(
        "\ufeff" + lines.map(row => row.map(cell).join(",")).join("\r\n") + "\r\n",
        "text/csv",
        "left-out.csv"
    )
}
// Each thing that is as it was added (takeBack#Thing). The others stay, and so do places and boxes. One that is not all added yet stops with that
function takeBack(importId) {
    const found = kept(importId)
    if (!found || (!found.isDone && !found.isBegun)) return gone()
    const own = {importId: found.importId}
    const {out: run, failure} = found.isBegun ? act(SERVICES + "start#Import", own) : {}
    if (failure) return void ec.message.addError(failure)
    let count = 0
    for (const {assetId} of thingsOf(own.importId))
        if (act(SERVICES + "takeBack#Thing", {...own, assetId}).out?.isTakenBack) count++
    const result = kept(own.importId)?.result || {thereCount: 0, leftList: [], isStopped: true}
    const taken = {...result, takenBack: (result.takenBack || 0) + count}
    if (run?.runKey) finish(own.importId, run.runKey, taken)
    else lib.uncheckedCall("update#" + IMPORT, {...own, resultText: JSON.stringify(taken)})
    const stays = thingsOf(own.importId).length
    if (stays)
        ec.message.addMessage(
            counted(stays, [
                null,
                "1 thing stays: you or somebody else has changed it since, or something is about it already, or it was added more than a day ago.",
                "${count} things stay: you or somebody else has changed them since, or something is about them already, or they were added more than a day ago."
            ]),
            "warning"
        )
    else ec.message.addMessage(L("All of it is taken back"), "success")
}

;({
    ...{fileForm, saveFile, columnsForm, saveColumns, forget, checkForm, add, done, sendLeft, takeBack},
    ...{guessed, TARGETS}
})
