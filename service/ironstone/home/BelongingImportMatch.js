// Which row of a list is a thing that came from a list before, for BelongingImport.js. CC0 plus patent grant.
//
// A thing that came from a list keeps in its operationKey which row it was: import:<its number in the old list>:<its name>:<each other field that the row had>:<the how manieth of its like>, all but the
// last as the start of a digest. So the order of the columns does not count, nor one that was not taken, as that of the reasons in a file of rows that were left out.
//
//   there    it is the same: its number and its name agree, or all that the row says
//   like     it may be: the name is the same, at most two other fields say something else, and none of those that tell one thing from another (its number, serial number, plate, VIN)
//   number   another thing came with the same number, as two lists often both begin with 1: this one is new
//
// Each thing is taken for one row of a list at most, so that three chairs that read the same stay three.
const {text} = ec.resource.script("component://framework/service/org/moqui/ScriptLib.js")
const belongings = ec.resource.script("component://mr-mantle/service/mantle/product/BelongingAccess.js")
const {key, exact} = ec.resource.script("component://mr-home/service/ironstone/home/BelongingImportFile.js")
const sha = (words, length) => ec.resource.digestText(words, "sha256").slice(0, length)
// Each field by a letter of its own, which stays with it
const LETTERS = {
    ...{place: "a", box: "b", kind: "c", whose: "d", itemCount: "e", manufacturerName: "f", modelName: "g", modelYear: "h"},
    ...{serialNumber: "i", shopBarcode: "j", licensePlate: "k", vin: "l", acquiredDate: "m", acquiredFromName: "n"},
    ...{acquireCost: "o", acquireCostUomId: "p", warrantyThruDate: "q", comments: "r"}
}
const OWN = ["serialNumber", "licensePlate", "vin"].map(name => LETTERS[name])
const DIGEST = 6
const MOST_OTHER = 2
// so many things of one name are looked through for one that is like a row
const MOST_ALIKE = 50
const fieldsOf = said => new Map((said.match(new RegExp(`.{${DIGEST + 1}}`, "g")) || []).map(each => [each[0], each.slice(1)]))
// {number, name, said, base} of a row. cellOf(name): what it has for a field of BelongingImport.js
function signOf(cellOf) {
    const number = cellOf("reference") ? sha(exact(cellOf("reference")), 16) : ""
    const name = sha(key(cellOf("assetName")) || exact(cellOf("assetName")), 16)
    const said = Object.entries(LETTERS)
        .filter(([field]) => cellOf(field))
        .map(([field, letter]) => letter + sha(exact(cellOf(field)), DIGEST))
        .join("")
    return {number, name, said, base: [number, name, said].join(":")}
}
function isLike(row, thing) {
    if (row.number && thing.number && row.number !== thing.number) return false
    const [mine, its] = [fieldsOf(row.said), thing.fields]
    const other = Array.from(mine.keys()).filter(letter => its.has(letter) && its.get(letter) !== mine.get(letter))
    return other.length <= MOST_OTHER && !other.some(letter => OWN.includes(letter))
}
// Goes through the rows, {sign} each, and gives each found: {kind, thing: {assetId, assetName, receivedDate, isGone}} or null, and operationKey, the one that a thing of it gets. besides: the ids of things
// that this import has added itself
function match(rows, organizationPartyId, besides) {
    const query = belongings.things(organizationPartyId).condition("operationKey", "like", "import:%")
    const earlier = Array.from(
        query
            .selectField("assetId,assetName,operationKey,statusId,receivedDate")
            .orderBy("receivedDate,assetId")
            .useCache(false)
            .list(),
        row => {
            const [, number, name, said, count] = row.operationKey.split(":")
            const {assetId, assetName, receivedDate, statusId} = row
            return {
                ...{assetId, assetName, receivedDate, isGone: belongings.LEFT.includes(statusId)},
                ...{number, name, said, fields: fieldsOf(said || ""), base: [number, name, said].join(":"), count: Number(count)}
            }
        }
    )
    const taken = new Set(besides)
    const byName = new Map()
    const byNumber = new Map()
    const counts = new Map()
    for (const thing of earlier) {
        counts.set(thing.base, (counts.get(thing.base) || new Set()).add(thing.count))
        if (taken.has(thing.assetId)) continue
        byName.set(thing.name, (byName.get(thing.name) || []).concat(thing))
        if (thing.number && !byNumber.has(thing.number)) byNumber.set(thing.number, thing)
    }
    const take = (row, kind, test) => {
        const thing = (byName.get(row.sign.name) || [])
            .filter(each => !taken.has(each.assetId))
            .slice(0, kind === "like" ? MOST_ALIKE : undefined)
            .find(test)
        if (!thing) return
        taken.add(thing.assetId)
        row.found = {kind, thing}
    }
    // what is sure before what is not, whatever the order of the rows
    for (const row of rows) if (row.sign.number) take(row, "there", thing => thing.number === row.sign.number)
    for (const row of rows) if (!row.found) take(row, "there", thing => thing.base === row.sign.base)
    for (const row of rows) if (!row.found) take(row, "like", thing => isLike(row.sign, thing))
    for (const row of rows) {
        const {number, base} = row.sign
        if (!row.found && number && byNumber.has(number)) row.found = {kind: "number", thing: byNumber.get(number)}
        const had = counts.get(base) || new Set()
        let count = 1
        while (had.has(count)) count++
        counts.set(base, had.add(count))
        row.operationKey = `import:${base}:${count}`
    }
}

;({signOf, match, LETTERS})
