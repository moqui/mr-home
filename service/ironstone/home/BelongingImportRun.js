// The acts of an import of belongings, each a service of BelongingImportServices.xml in a transaction of its own (BelongingImport.js calls them; plan/design-home-auto.md §6.5): an import is begun, each
// of its things is added and written down as its own, it is finished, its things are taken back, and what is a week old is deleted. Each holds the household first and then the import, as Mantle holds the
// household first for each thing.
//
// Who begins an import that is begun already goes on with it: the run there was finds that it is no more the one that counts (runKey), and stops before its next thing. CC0 plus patent grant.
const lib = ec.resource.script("component://mr-mantle/service/mantle/ledger/EntityLib.js")
const {text} = ec.resource.script("component://framework/service/org/moqui/ScriptLib.js")
const belongings = ec.resource.script("component://mr-mantle/service/mantle/product/BelongingAccess.js")
const [IMPORT, THING] = ["ironstone.home.BelongingImport", "ironstone.home.BelongingImportThing"]
const KEPT_DAYS = 7
const keptSince = () => lib.ms(ec.user.nowTimestamp) - KEPT_DAYS * 86400000
const isOld = row => lib.ms(row.createdDate) < keptSince()
const thingsOf = importId => Array.from(lib.find(THING, {importId}).orderBy("rowNumber").useCache(false).list())
function drop(importId) {
    ec.transaction.runUseOrBegin(null, "Error deleting an import of belongings", () => {
        // a run that adds to it is through with its thing first
        if (!lib.find(IMPORT, {importId}).forUpdate(true).one()) return
        for (const {assetId} of thingsOf(importId)) lib.uncheckedCall("delete#" + THING, {importId, assetId})
        lib.uncheckedCall("delete#" + IMPORT, {importId})
    })
}
// The user's own import, held until the transaction ends
function held({organizationPartyId, importId}) {
    const here = belongings.hold(organizationPartyId)
    // a find by its whole key looks at nothing else, so whose it is is asked of the row
    const isOwn = row => row?.organizationPartyId === here && row.userId === ec.user.userId && !isOld(row)
    const rowOf = (isHeld = false) =>
        text(importId)
            ? lib
                  .find(IMPORT, {importId: text(importId)})
                  .forUpdate(isHeld)
                  .useCache(false)
                  .one()
            : null
    const row = isOwn(rowOf()) ? rowOf(true) : null
    if (!isOwn(row)) lib.denied("RECORD_UNAVAILABLE", ec.l10n.localize("That is not there any more. Choose the file again."))
    return row
}
// start#Import. Nothing for one that is done: the answer of an earlier press was lost
function start(p) {
    const row = held(p)
    if (row.finishedDate) return {runKey: null}
    const runKey = ec.user.randomString(20)
    // going on, it is as it was said at first
    const choicesText = row.runKey ? row.choicesText : text(p.choicesText) || null
    lib.uncheckedCall("update#" + IMPORT, {importId: row.importId, runKey, choicesText})
    return {runKey, choicesText}
}
// Whether another run goes on with the import, or it is done
const isOver = (row, p) => !!row.finishedDate || row.runKey !== text(p.runKey)
// add#Places and add#Box: what rows name that is not there, by Mantle's service for it
function makeBy(serviceName, p, values) {
    if (isOver(held(p), p)) return {isStopped: true}
    return lib.call(serviceName, {...values, organizationPartyId: p.organizationPartyId})
}
const addPlaces = p =>
    makeBy("mantle.facility.PlaceServices.add#Places", p, {parentFacilityId: p.parentFacilityId, placeList: p.placeList})
const addBox = p => makeBy("mantle.product.BelongingServices.store#Box", p, p.values)
// add#Thing
function addThing(p) {
    const row = held(p)
    const {importId} = row
    if (isOver(row, p)) return {isStopped: true}
    const out = lib.call("mantle.product.BelongingServices.store#Belonging", {
        ...p.values,
        organizationPartyId: p.organizationPartyId
    })
    if (ec.message.hasError()) return {}
    if (!out.alreadyApplied)
        lib.uncheckedCall("create#" + THING, {
            ...{importId, assetId: out.assetId, rowNumber: p.rowNumber},
            ...{revision: out.revision, addedDate: ec.user.nowTimestamp}
        })
    return {assetId: out.assetId, alreadyApplied: !!out.alreadyApplied}
}
// finish#Import: from here on what was added is the household's, and the text of the file goes
function finish(p) {
    const row = held(p)
    const {importId} = row
    if (isOver(row, p)) return {isStopped: true}
    lib.uncheckedCall("update#" + IMPORT, {
        ...{importId, finishedDate: ec.user.nowTimestamp, resultText: text(p.resultText)},
        ...{sourceText: null, draftText: null, choicesText: null}
    })
    return {isStopped: false}
}
// takeBack#Thing, as AddBelonging takes one back (delete#Belonging); and what anybody has changed since the import stays, the person's own changes too
function takeBack(p) {
    const {importId} = held(p)
    const key = {importId, assetId: text(p.assetId)}
    const added = lib.one(THING, key)
    if (!added) return {}
    const row = lib.one("mantle.product.asset.Asset", {assetId: key.assetId})
    // one that is not there has been taken back by itself
    if (!row) {
        lib.uncheckedCall("delete#" + THING, key)
        return {}
    }
    const fileCount = Array.from(
        ec.resource
            .script("component://mr-mantle/service/mantle/record/RecordContent.js")
            .find("mantle.product.asset.Asset", key.assetId, true)
            .list()
    ).length
    if (belongings.revisionOf(row) !== added.revision || fileCount) return {}
    lib.call("mantle.product.BelongingServices.delete#Belonging", {
        assetId: key.assetId,
        organizationPartyId: p.organizationPartyId
    })
    if (ec.message.hasError()) return {}
    lib.uncheckedCall("delete#" + THING, key)
    return {isTakenBack: true}
}
// clean#Imports: those of everybody that are a week old, done or not. What they added stays
function clean() {
    let deletedCount = 0
    const old = lib.find(IMPORT).condition("createdDate", "less", new Date(keptSince()))
    for (const {importId} of Array.from(old.selectField("importId").useCache(false).list())) {
        try {
            drop(importId)
            deletedCount++
        } catch (error) {
            ec.logger.error(`The import of belongings ${importId} could not be deleted: ${error.message}`)
        }
    }
    return {deletedCount}
}

;({start, addPlaces, addBox, addThing, finish, takeBack, clean, drop, isOld, thingsOf, IMPORT})
