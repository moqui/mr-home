// The labels of things and boxes (plan/design-home-auto.md §6.3, §6.5 BelongingLabels; screen/HomeAndAuto/Label.xml and Belongings/Labels.xml): what is printed, what a label's code says and
// where it leads. A label has the name and the number of a thing or a box, and its code an address of HOME: the household, the record and a mark. Nothing else of the home is on it, as a label
// is read by whoever carries the box: no place, no price, no serial number, and not whose it is.
//
// A box can have its label before it is there: such a label has the number that the box gets, and leads to the box in use that has it, or to adding that box.
//
// Mantle's mantle.product.BelongingServices says who sees and who changes what a label leads to. A label of another household, of a record that is gone and of nothing at all are one answer, so
// that nobody learns from a label what is there. CC0 plus patent grant.
const lib = ec.resource.script("component://mr-mantle/service/mantle/ledger/EntityLib.js")
const {text, unique} = ec.resource.script("component://framework/service/org/moqui/ScriptLib.js")
const belongings = ec.resource.script("component://mr-mantle/service/mantle/product/BelongingAccess.js")
const {says, call, list, part, ofPage} = ec.resource.script("component://mr-home/service/ironstone/home/PlacePages.js")
const BELONGINGS = "mantle.product.BelongingServices."
const SETTINGS = "ironstone.home.HomeAutoSettings"
const L = words => ec.l10n.localize(words)
const access = ec.resource.script("component://mr-mantle/service/mantle/Access.js")
// of the page, or of the request where a scan asks
const here = () => ec.context.get("householdPartyId") || access.household()
const idsOf = value => unique(list(Array.isArray(value) ? value : text(value).split(",")).map(text)).filter(Boolean)
const MOST = 300
// Those of what was chosen that are printed at once, boxes first, as an address has them, and how many were chosen: an address does not hold thousands
function firstOf({assetIds, boxIds, chosenCount}) {
    const [things, boxes] = [idsOf(assetIds), idsOf(boxIds)]
    const some = boxes.slice(0, MOST)
    return {
        boxIds: some.join() || null,
        assetIds: things.slice(0, MOST - some.length).join() || null,
        chosenCount: Math.max(things.length + boxes.length, whole(chosenCount, [1, 1000000], 0))
    }
}

// ===== the code =====
// The ids of two servers are often the same, and so are those of a server that was made anew: the mark tells the household of one from that of another. It is no secret and opens nothing
function markOf(organizationPartyId) {
    const profile = lib.one("mantle.party.HouseholdProfile", {organizationPartyId})
    return ec.resource.digestText([organizationPartyId, lib.ms(profile?.setUpDate) ?? ""].join("|"), "sha256").slice(0, 8)
}
// What a label names, by the parameter of its address. Those of the pages it leads to, as a terminal keeps the parameters that it asked with
const KINDS = {box: "containerId", thing: "assetId", number: "number"}
function rootUrl() {
    try {
        return text(ec.web?.getWebappRootUrl(true, null)).replace(/\/+$/, "")
    } catch (error) {
        ec.logger.error("The address of this server is not known for a label: " + (error?.message ?? error))
        return ""
    }
}
const linkOf = ({kind, id}, root, mark) =>
    `${root}/qapps/HomeAndAuto/Label?householdPartyId=${encodeURIComponent(here())}&${KINDS[kind]}=${encodeURIComponent(id)}&mark=${mark}`
// A code that a scanner read, as what it names: {kind, id} of a label of the household in use, {} of any other label of HOME, or null for what is none
function read(code) {
    const query = /\/HomeAndAuto\/Label\/?\?(\S*)$/.exec(text(code))?.[1]
    if (query === undefined) return null
    const values = {}
    for (const each of query.split("#")[0].split("&")) {
        const [name, value = ""] = each.split("=")
        try {
            values[name] = decodeURIComponent(value.replace(/\+/g, " "))
        } catch (_) {
            return {}
        }
    }
    return values.householdPartyId === here() ? named(values) : {}
}
// {kind, id} of the values of an address, or {}
function named(values) {
    const kind = Object.keys(KINDS).find(name => text(values[KINDS[name]]))
    return kind && here() && text(values.mark) === markOf(here()) ? {kind, id: text(values[KINDS[kind]])} : {}
}
const same = (a, b) => text(a).toLowerCase() === text(b).toLowerCase()
// The record that {kind, id} names here: {box} or {thing}, rows of Mantle's finds; {number} for a number that no box in use has; or {}
function recordOf({kind, id}) {
    if (kind === "thing") return asRow("thing", part(BELONGINGS + "get#Belonging", ofPage({assetId: id})).out?.belonging)
    if (kind === "box") return asRow("box", part(BELONGINGS + "find#Boxes", ofPage({containerId: id})).out?.boxList)
    if (kind !== "number") return {}
    const {out} = part(BELONGINGS + "find#Boxes", ofPage({code: id, pageSize: 50}))
    if (!out) return {}
    const box = list(out.boxList).find(row => same(row.boxNumber, id))
    return box ? {box} : {number: id, mayEdit: out.mayEdit === true}
}
function asRow(kind, found) {
    const row = found?.assetId ? found : list(found)[0]
    return row ? {[kind]: row} : {}
}

// ===== the page that a label opens (Label.xml) =====
// Leads on to what the label names. What is left for the page: {nothing}, or {number, mayEdit} of a box that is not there yet
function open(values) {
    const {notice, householdName} = ec.context.get("householdContext") || {}
    // somebody of this household, who has not the app: what the label is of is not told them either
    if (notice === "appOff") {
        const {offText} = ec.resource.script("component://mr-home/screen/Shared/HouseholdRoot.js")
        return {nothing: offText("HomeAndAuto", householdName)}
    }
    const {box, thing, number, mayEdit} = notice ? {} : recordOf(named(values))
    if (box) return lead("Belongings/BoxDetail", {containerId: box.containerId})
    if (thing && thing.isVehicle) return lead("Vehicles/VehicleDetail/Now", {assetId: thing.assetId})
    if (thing) return lead("Belongings/BelongingDetail/About", {assetId: thing.assetId})
    if (number) return {number, numberText: numberText(number), mayEdit}
    return {
        nothing: L(
            "This label leads to nothing here. It may be of another household, or of something that is not listed any more."
        )
    }
}
function lead(path, ids) {
    // the shell's menu asks the actions of this page too, and is led nowhere
    if (!list(sri.getScreenUrlInfo().preTransitionPathNameList).includes("Label")) return {}
    const url = sri
        .buildUrl("//HomeAndAuto/" + path)
        .addParameters({householdPartyId: here(), ...ids})
        .getUrlWithParams()
    // as VehiclePages.js leadOn: a terminal follows a redirect with its status alone
    if (sri.getRenderMode() === "tui") ec.web.response.sendRedirect(url)
    sri.sendRedirectAndStopRender(url)
    return {}
}

// ===== what is printed =====
// Sheets as shops sell them, in mm: the page, how many labels beside and below each other, the size of one, where the first is and how far it is to the next. One label is a page of its own, for a
// printer of labels
const A4 = [210, 297]
const LETTER = [215.9, 279.4]
const SHEETS = {
    a4x21: {page: A4, grid: [3, 7], size: [63.5, 38.1], first: [7.2, 15.1], step: [66, 38.1]},
    a4x14: {page: A4, grid: [2, 7], size: [99.1, 38.1], first: [4.7, 15.1], step: [101.6, 38.1]},
    a4x65: {page: A4, grid: [5, 13], size: [38.1, 21.2], first: [4.7, 10.7], step: [40.6, 21.2]},
    letter30: {page: LETTER, grid: [3, 10], size: [66.7, 25.4], first: [4.8, 12.7], step: [69.9, 25.4]},
    letter10: {page: LETTER, grid: [2, 5], size: [101.6, 50.8], first: [4, 12.7], step: [106.4, 50.8]},
    one62: {page: [62, 29], grid: [1, 1], size: [62, 29], first: [0, 0], step: [62, 29]},
    one89: {page: [89, 36], grid: [1, 1], size: [89, 36], first: [0, 0], step: [89, 36]}
}
const perSheet = ({grid}) => grid[0] * grid[1]
const sheetText = ({page, size, grid}) => {
    const sizeText = size.map(each => ec.l10n.format(each, "#,##0.#")).join(" × ")
    if (perSheet({grid}) === 1) return says("One label, ${size} mm", {size: sizeText})
    return says("${paper}, ${count} labels of ${size} mm", {
        paper: page === A4 ? "A4" : L("Letter##Paper"),
        count: perSheet({grid}),
        size: sizeText
    })
}
const sheetOptions = () => Object.entries(SHEETS).map(([key, sheet]) => ({key, text: sheetText(sheet)}))
// The paper of the household's country, by how it counts: Letter where miles are
const usualSheet = () => (ec.context.get("householdContext")?.unitSystemEnumId === "HusUsCustomary" ? "letter30" : "a4x21")
const whole = (value, [low, high], other) => {
    const number = Number(text(value))
    return text(value) && Number.isInteger(number) && number >= low && number <= high ? number : other
}
const numberText = number => says("Box ${number}", {number})
// The labels that the page is asked for (assetIds and boxIds of firstOf): {labels: [{kind, id, name, numberText}], missed (how many of the chosen are not there), mayEdit, failure}
function chosen({assetIds, boxIds, firstNumber, labelCount}) {
    const [things, boxes] = [idsOf(assetIds), idsOf(boxIds)]
    const asked = {pageNoLimit: "true"}
    const all = part(BELONGINGS + "find#Boxes", ofPage(boxes.length ? asked : {pageSize: 1}))
    if (all.failure) return {labels: [], missed: 0, failure: all.failure}
    const found = things.length
        ? list(part(BELONGINGS + "find#Belongings", ofPage({...asked, assetIdList: things})).out?.belongingList)
        : []
    const standing = boxes.length ? list(all.out.boxList).filter(row => boxes.includes(row.containerId)) : []
    const mayEdit = all.out.mayEdit === true
    const count = mayEdit && whole(firstNumber, [1, HIGHEST], 0) ? whole(labelCount, [1, MOST], 0) : 0
    const labels = [
        ...standing.map(row => ({
            ...{kind: "box", id: row.containerId, name: row.boxName || ""},
            numberText: numberText(row.boxNumber || row.containerId)
        })),
        ...found.map(row => ({
            ...{kind: "thing", id: row.assetId, name: row.assetName},
            numberText: says("No. ${number}", {number: row.assetId})
        })),
        ...Array.from({length: count}, (_, at) => String(Number(text(firstNumber)) + at)).map(number => ({
            ...{kind: "number", id: number, name: "", isBlank: true, numberText: numberText(number)}
        }))
    ]
    return {
        labels: labels.slice(0, MOST),
        missed: things.length + boxes.length - found.length - standing.length,
        mayEdit,
        nextNumber: mayEdit ? nextNumber(all.out.nextBoxNumber) : null,
        isAhead: mayEdit && Number(nextNumber(all.out.nextBoxNumber)) > Number(all.out.nextBoxNumber || 1),
        thingOptions: found.map(row => ({key: row.assetId, text: row.assetName})),
        boxOptions: standing.map(row => ({key: row.containerId, text: row.boxName || numberText(row.boxNumber)}))
    }
}
// The labels with their codes. One whose code is not drawn is left out and named in the log, and the others are printed
function coded(labels) {
    const [root, mark] = [rootUrl(), markOf(here())]
    return labels
        .map(label => {
            const link = linkOf(label, root, mark)
            try {
                return {...label, link, codeSvg: ec.resource.barcodeSvg("QR", link, {moduleWidth: 0.4, quietZone: 4})}
            } catch (error) {
                ec.logger.error(`The label of ${label.kind} ${label.id} has no code: ${error?.message ?? error}`)
                return null
            }
        })
        .filter(Boolean)
}
const SHOWN = 12
// Labels.xml
function page(given) {
    const {chosenCount, ...ids} = firstOf(given)
    const asked = {...given, ...ids}
    const {labels, ...more} = chosen(asked)
    const sheetId = Object.hasOwn(SHEETS, text(asked.sheet)) ? text(asked.sheet) : usualSheet()
    const most = perSheet(SHEETS[sheetId])
    const startAt = whole(asked.startAt, [1, most], 1)
    const values = {
        assetIds: idsOf(asked.assetIds).join(),
        boxIds: idsOf(asked.boxIds).join(),
        ...{sheet: sheetId, startAt, chosenCount: chosenCount > MOST ? chosenCount : null},
        firstNumber: labels.some(({isBlank}) => isBlank) ? text(asked.firstNumber) : null,
        labelCount: labels.some(({isBlank}) => isBlank) ? text(asked.labelCount) : null
    }
    const root = rootUrl()
    return {
        ...more,
        values,
        // a field that is empty falls back to what the page has by that name
        blankValues: {firstNumber: null, labelCount: most > 1 ? most : 10, sheet: sheetId},
        sheetOptions: sheetOptions(),
        isSheet: most > 1,
        hasLabels: labels.length > 0,
        countText: labels.length === 1 ? L("1 label") : says("${count} labels", {count: labels.length}),
        missedText: more.missed > 0 ? L("Something that was chosen is not listed any more, and has no label here.") : null,
        cutText:
            chosenCount > MOST
                ? says("These are the first ${count} of ${total}. Print them, and then choose the others.", {
                      count: MOST,
                      total: chosenCount
                  })
                : null,
        nextText: more.nextNumber ? says("The next box gets number ${number}.", {number: more.nextNumber}) : null,
        moreText: labels.length > SHOWN ? says("and ${count} more##Labels", {count: labels.length - SHOWN}) : null,
        rootText: says("A phone that scans a label opens ${address}", {address: root || "–"}),
        // a phone finds no server by this name
        isLocal: /^https?:\/\/(localhost|127\.|\[::1\])/.test(root),
        shownList: coded(labels.slice(0, SHOWN))
    }
}
const html = value => WebUtilities.encodeHtml(String(value ?? ""))
// What is printed, a whole document: each label at its place on a page of that size. The code is as large as the label lets it be, up to 30 mm
function printed(given) {
    const asked = {...given, ...firstOf(given)}
    const {labels, failure} = chosen(asked)
    if (failure || !labels.length) return null
    const sheet = SHEETS[Object.hasOwn(SHEETS, text(asked.sheet)) ? text(asked.sheet) : usualSheet()]
    const most = perSheet(sheet)
    const {page: paper, grid, size, first, step} = sheet
    const cells = Array(whole(asked.startAt, [1, most], 1) - 1)
        .fill(null)
        .concat(coded(labels))
    const code = Math.min(30, size[1] - 3, size[0] * 0.5)
    const isSmall = size[1] < 24
    const one = (label, at) => {
        if (!label) return ""
        const place = [first[0] + (at % grid[0]) * step[0], first[1] + Math.floor(at / grid[0]) * step[1]]
        const words = label.isBlank
            ? `<b>${html(label.numberText)}</b><i></i>`
            : (label.name ? `<b>${html(label.name)}</b>` : "") + `<span>${html(label.numberText)}</span>`
        return `<div class="label" style="left:${place[0].toFixed(2)}mm;top:${place[1].toFixed(2)}mm">${label.codeSvg}<div class="words">${words}</div></div>`
    }
    const sheets = []
    for (let at = 0; at < cells.length; at += most)
        sheets.push(
            `<div class="sheet">${cells
                .slice(at, at + most)
                .map(one)
                .join("")}</div>`
        )
    return `<!DOCTYPE html>
<html lang="${html(text(ec.user.locale).replace("_", "-"))}"><head><meta charset="utf-8"><title>${html(L("Labels"))}</title><style>
@page{size:${paper[0]}mm ${paper[1]}mm;margin:0}
body{margin:0;background:#fff;color:#000;font:${isSmall ? 7 : 10}pt Helvetica,Arial,"Noto Sans SC","Microsoft YaHei",sans-serif}
.sheet{position:relative;width:${paper[0]}mm;height:${(paper[1] - 0.2).toFixed(1)}mm;overflow:hidden;break-after:page}
.sheet:last-child{break-after:auto}
.label{position:absolute;box-sizing:border-box;width:${size[0]}mm;height:${size[1]}mm;padding:1.5mm;overflow:hidden;display:flex;align-items:center;gap:1mm}
.label svg{flex:none;width:${code}mm;height:${code}mm}
.words{flex:1;min-width:0;overflow-wrap:anywhere}
.words b,.words span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
.words span{margin-top:0.5mm}
.words i{display:block;margin-top:${isSmall ? 5 : 8}mm;border-bottom:0.2mm solid #000}
</style></head><body>${sheets.join("")}</body></html>`
}
// The answers of Print and of PDF. Where nothing is left to print, or this server makes no PDF, a page says so
const sorry = words =>
    ec.web.sendTextResponse(
        `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${html(L("Labels"))}</title></head><body><p>${html(words)}</p></body></html>`,
        "text/html",
        null
    )
function sendPrint(asked) {
    const document = printed(asked)
    if (document) ec.web.sendTextResponse(document, "text/html", null)
    else sorry(L("There is no label to print. Go back and choose again."))
}
function sendPdf(asked) {
    const document = printed(asked)
    if (!document) return sorry(L("There is no label to print. Go back and choose again."))
    try {
        ec.web.sendBytesResponse(
            ec.resource.xslFoTransform(document, null, null, "application/pdf"),
            "application/pdf",
            true,
            "labels.pdf"
        )
    } catch (error) {
        ec.logger.error("The labels were not made into a PDF: " + (error?.message ?? error))
        ec.message.clearErrors()
        sorry(L("This server makes no PDF now. Go back and press Print instead."))
    }
}

// ===== the numbers of boxes to come =====
// No label for a box to come has a higher one, as every next box comes after the highest. Where the boxes do, labels go on so far after them
const HIGHEST_LABEL = 99999
const HIGHEST = 999999999
// The number to offer for the next box: next, what Mantle offers, or one after the last label that was made for one to come
function nextNumber(next, organizationPartyId = here()) {
    const last = Number(lib.one(SETTINGS, {organizationPartyId})?.lastLabelNumber || 0)
    return String(Math.max(Number(next) || 1, last + 1))
}
const keepLast = (organizationPartyId, lastLabelNumber) =>
    lib.uncheckedCall((lib.one(SETTINGS, {organizationPartyId}) ? "update#" : "create#") + SETTINGS, {
        organizationPartyId,
        lastLabelNumber
    })
// reserve#LabelNumbers. The household is held, so that two who ask at once get numbers that follow each other
function reserve(p) {
    const organizationPartyId = belongings.hold(p.organizationPartyId)
    const {nextBoxNumber} = call(BELONGINGS + "find#Boxes", {organizationPartyId, pageSize: 1})
    const next = Number(nextNumber(nextBoxNumber, organizationPartyId))
    const count = whole(p.labelCount, [1, MOST], 0)
    if (!count) belongings.refuse("VALUE_INVALID", "Say how many labels, from 1 to ${most}", {most: MOST})
    const nextBox = Number(nextBoxNumber || 1)
    const most = (nextBox > HIGHEST_LABEL ? nextBox + HIGHEST_LABEL : HIGHEST_LABEL) - count + 1
    if (!text(p.firstNumber) && next > most)
        belongings.refuse("VALUE_INVALID", "So many numbers are not left. Ask for fewer labels, or count on from the boxes")
    const first = text(p.firstNumber) ? whole(p.firstNumber, [1, most], 0) : next
    if (!first) belongings.refuse("VALUE_INVALID", "Give the first number as a whole number, up to ${most}", {most})
    const last = first + count - 1
    if (last >= next) keepLast(organizationPartyId, last)
    return {firstNumber: String(first), labelCount: count, isAgain: first < next}
}
// reset#LabelNumbers
function reset(p) {
    keepLast(belongings.hold(p.organizationPartyId), null)
}
// What the form of Labels.xml sends: the numbers of the labels to show, or none where it was refused
function makeBlank({firstNumber, labelCount}) {
    const out = call("ironstone.home.HomeAutoServices.reserve#LabelNumbers", ofPage({firstNumber, labelCount}))
    if (ec.message.hasError()) return {}
    if (out.isAgain) ec.message.addMessage(L("A box or an earlier label may have some of these numbers already."), "warning")
    return {firstNumber: out.firstNumber, labelCount: out.labelCount}
}

;({
    ...{read, recordOf, open, page, printed, sendPrint, sendPdf, nextNumber, reserve, reset, makeBlank, idsOf, firstOf, markOf}
})
