// The history of a thing or vehicle as a file (plan/design-home-auto.md §13; screen/HomeAndAuto/Belongings/BelongingDetail/History.xml): a PDF for a buyer or an insurer, and the rows of a CSV. It has what
// the page History shows this person, every page of it, and says what thing it is. What it cost is left out of both, also for who sees that on the page, unless they ask for it; for who may not, Mantle's
// get#AssetHistory has no price to tell. The number of a paper, as of an insurance, is left out too: a buyer has no use for it. Every day has its year, as a paper is read later. CC0 plus patent grant.
const {text} = ec.resource.script("component://framework/service/org/moqui/ScriptLib.js")
const pages = ec.resource.script("component://mr-home/service/ironstone/home/PlacePages.js")
const {says, list, part, ofPage, todayHere} = pages
const print = ec.resource.script("component://mr-home/service/ironstone/home/PdfPages.js")
const {html} = print
const BELONGINGS = "mantle.product.BelongingServices."
const L = words => ec.l10n.localize(words)
const dated = day => (day ? ec.resource.script("component://mr-home/service/ironstone/home/Chores.js").dateText(day, "") : "")
// The most entries of a PDF, the latest ones; a CSV has all
const MOST = 2000
// Every entry, page after page, or as many as most: {failure, rows, isCut}
function entriesOf(assetId, withPrices, most = Infinity) {
    const rows = []
    let cursor = null
    do {
        const {out, failure} = part(BELONGINGS + "get#AssetHistory", ofPage({assetId, cursor, pageSize: 100}))
        if (failure) return {failure, rows: [], isCut: false}
        rows.push(...list(out.historyList))
        cursor = out.nextCursor || null
    } while (cursor && rows.length < most)
    return {
        failure: null,
        rows: rows
            .slice(0, most)
            .filter(({kind}) => withPrices || kind !== "price")
            .map(row => ({...row, registrationNumber: null})),
        isCut: !!cursor || rows.length > most
    }
}
// As the page has its list: the day is a date there, and the words are in the language of who asks
function inFile({assetId, withPrices}) {
    const thing = part(BELONGINGS + "get#Belonging", ofPage({assetId})).out?.belonging
    const {failure, rows} = entriesOf(assetId, text(withPrices) === "Y")
    const named = rows.map(row => ({assetName: thing?.assetName || "", ...row}))
    return {failure, historyList: pages.happened(named, "", day => day)}
}
// What tells this thing from another
const factsOf = thing =>
    [
        ["Maker", thing.manufacturerName],
        ["Model##Belonging", thing.modelName],
        ["Year##Model", thing.modelYear],
        ["License plate", thing.licensePlate],
        ["Vehicle number (VIN)", thing.vin],
        ["Serial number", thing.serialNumber]
    ].filter(([, value]) => text(value))

const style = () => `@page{size:${print.isLetter() ? "letter" : "A4"};margin:15mm}
body{margin:0;background:#fff;color:#000;font:10pt ${print.FONTS}}
h1{font-size:15pt;margin:0 0 2mm;overflow-wrap:anywhere}
p{margin:0 0 1mm;overflow-wrap:anywhere}
table{width:100%;table-layout:fixed;border-collapse:collapse;margin-top:5mm}
thead{display:table-header-group}
tr{break-inside:avoid}
th,td{border-bottom:0.2mm solid #000;padding:1.2mm 2mm 1.2mm 0;text-align:left;vertical-align:top;overflow-wrap:anywhere}`
// The document: {title, fileName, page}, or {failure}
function paper({assetId, withPrices}) {
    const {out, failure} = part(BELONGINGS + "get#Belonging", ofPage({assetId}))
    const thing = out?.belonging
    if (!thing) return {failure: failure || L("That is not available")}
    const {failure: none, rows, isCut} = entriesOf(assetId, text(withPrices) === "Y", MOST)
    if (none) return {failure: none}
    const lines = pages.happened(
        rows.map(row => ({assetName: thing.assetName || "", ...row})),
        "",
        dated
    )
    const title = says("History of ${name}", {name: thing.assetName || ""})
    const told = [
        ...factsOf(thing).map(([words, value]) => says("${what}: ${value}##Fact", {what: L(words), value})),
        says("As of ${day}", {day: dated(todayHere())}),
        ...(isCut ? [says("Only the latest ${count} entries are here.", {count: ec.l10n.format(MOST, "#,##0")})] : [])
    ]
    const body = [
        `<h1>${html(title)}</h1>`,
        ...told.map(line => `<p>${html(line)}</p>`),
        '<table><colgroup><col style="width:30mm"><col></colgroup>',
        `<thead><tr><th>${html(L("Day##Date"))}</th><th>${html(L("What happened"))}</th></tr></thead><tbody>`,
        ...lines.map(({dayText, whatText}) => `<tr><td>${html(dayText)}</td><td>${html(whatText)}</td></tr>`),
        "</tbody></table>"
    ].join("")
    return {title, fileName: `history-${todayHere()}.pdf`, page: print.document({title, style: style(), body})}
}
function sendPdf(asked) {
    const {failure, title, fileName, page} = paper(asked)
    if (failure) return print.refused()
    print.sendPdf(page, {title, fileName, noPdf: "This server makes no PDF now."})
}
;({inFile, paper, sendPdf})
