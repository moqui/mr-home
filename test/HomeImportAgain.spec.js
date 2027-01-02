// A list of belongings that is brought in again, or a second one (service/ironstone/home/BelongingImportMatch.js, BelongingImportRun.js, BelongingImport.js): which row is a thing that is here already, which may
// be, and which is new; an import that is interrupted and goes on, or is pressed twice; what is taken back; and when what is kept of it is deleted. HomeBelongingImport.spec.js has the steps of one list.
// Bob organizes the Jones household and Carol is a member of it who may change belongings.
// Run: ./moq test mr-home --spec HomeImportAgain
const kit = ec.resource.script("component://mr-home/test/HomeSpecLib.js").lib({prefix: "HQZ", call, login, signedInAgo})
const {id, rows} = kit
const {walk} = ec.resource.script("component://mr-home/test/HomeWalkLib.js")
const {visit} = walk({...kit, login, logout, call, home: id("JONES")})
const {people, inAuto, store, ASSET} = ec.resource
    .script("component://mr-home/test/HomeBelongingFixture.js")
    .belongings({...kit, make: kit.make})
const pages = ec.resource.script("component://mr-home/service/ironstone/home/BelongingImport.js")
const IMPORT = "ironstone.home.BelongingImport"
const THING = "ironstone.home.BelongingImportThing"
const SERVICES = "ironstone.home.BelongingImportServices."
const DONE = "HomeAndAuto/Belongings/Imported"
const at = {}
const file = (...lines) => uploadedFile("list.csv", lines.join("\r\n"), "text/csv")
const things = () => rows(ASSET, {ownerPartyId: id("JONES")})
const countOf = name => things().filter(row => row.assetName === name).length
const counts = (...names) => names.map(countOf).join()
const named = name => things().find(row => row.assetName === name)
const own = importId => ({importId, organizationPartyId: id("JONES")})
// The look at a list, its columns as they are found out: {importId, rows: {number of the row: "what happens: why: the thing it is"}, check}
function looks(name, listFile, more = {}) {
    const look = inAuto(name, () => {
        const {importId} = pages.saveFile({importId: null, listFile, characterSet: ""}) || {}
        const {values} = pages.columnsForm(importId)
        const columns = Object.fromEntries(Object.keys(pages.TARGETS).map(field => [field, values["of_" + field]]))
        pages.saveColumns({...values, importId, currencyUomId: "USD", columns, ...more})
        const check = pages.checkForm(importId)
        const words = Array.from(check.rowList || [], row => [
            row.rowNumber,
            [row.stateText, row.whyText, row.foundName].filter(Boolean).join(": ")
        ])
        return {importId, check, rows: Object.fromEntries(words)}
    })
    if (look.error) throw new Error(look.error)
    return look
}
const adds = (name, importId, choices = {}) =>
    inAuto(name, () => {
        pages.add({importId, ...choices})
        return ec.message.getErrorsString()
    })
const brings = (name, listFile, choices) => {
    const look = looks(name, listFile)
    adds(name, look.importId, choices)
    return look
}
const done = (name, importId) => inAuto(name, () => pages.done(importId))
const words = page => Array.from(page.countList, each => each.words).join(" ")

spec({
    stepwise: true,
    setupSpec() {
        Object.assign(at, people())
    },
    cleanup() {
        ec.message.clearErrors()
    }
})

feature("two lists that each number from 1 are both added, and a row is here already only where its number and its name are", {
    when() {
        brings("BOB", file("ID,Name", "1,Bob saw", "2,Bob drill"))
        at.second = looks("CAROL", file("ID,Name", "1,Carol piano", "2,Carol harp", "3,Carol flute"))
        adds("CAROL", at.second.importId, {leaveRows: "3"})
        at.secondDone = done("CAROL", at.second.importId)
        at.third = looks("CAROL", file("ID,Name", "1,Carol stool", "2,Carol mat"))
        adds("CAROL", at.third.importId, {leaveRows: ["3"]})
        // the same numbers and names, with more said of them
        at.again = looks("BOB", file("ID,Name,Notes", "1,bob SAW,sharp", "2,Bob drill,"))
        // one number for three rows
        at.sevens = looks("BOB", file("ID,Name", "7,Aa one", "7,Aa two", "7,Aa two"))
    },
    then() {
        at.second.rows[2] == "Will be added: Number 1 is already “Bob saw”"
        at.second.rows[4] == "Will be added"
        at.second.check.numberText == "These have a number that another thing has already: Carol piano, Carol harp"
        at.second.check.numberOptions.map(row => row.key).join() == "all,2,3"
        counts("Bob saw", "Bob drill", "Carol piano", "Carol flute") == "1,1,1,1"
        countOf("Carol harp") == 0
        at.secondDone.leftList.map(row => row.name + ": " + row.why).join() == "Carol harp: Number 2 is already “Bob drill”"
        counts("Carol stool", "Carol mat") == "1,0"
        at.again.rows[2] == "Here already: Bob saw"
        at.again.rows[3] == "Here already: Bob drill"
        at.sevens.rows[2] == "Will be added"
        at.sevens.rows[3] == "Will be added: Row 2 has the same number, 7"
        at.sevens.rows[4] == "Left out: Row 3 has the same number, 7"
        at.again.check.rowList.every(row => row.foundId === named(row.foundName).assetId)
    }
})

feature(
    "a row that was put right in the file of those left out is known in the whole list again, and where that is not sure it is left out until it is chosen",
    {
        when() {
            const list = ["Name,Place,Notes", "Kayak,Boat house,red", "Tent,Garage,", "Cup,Garage,blue", "Cup,Garage,blue"]
            at.first = brings("BOB", file(...list))
            at.sent = visit("BOB", go => go.file(DONE + "/leftOut", {importId: at.first.importId}))
            brings(
                "BOB",
                file(
                    ...at.sent
                        .trim()
                        .split("\r\n")
                        .map(line => line.replace("Boat house", "Garage"))
                )
            )
            at.afterRight = counts("Kayak", "Tent", "Cup")
            at.whole = brings("BOB", file(...list), {newPlaces: "without"})
            at.afterWhole = counts("Kayak", "Tent", "Cup")
            // the columns in another order, and one more
            at.turned = looks("BOB", file("Shop,Notes,Place,Name", ",blue,Garage,Cup", "x,,Garage,Tent"))
            // another thing by its serial number
            at.other = looks("BOB", file("Name,Serial", "Tent,S-9"))
            at.chosen = brings("BOB", file("Name,Notes", "Tent,green"), {addRows: "all"})
        },
        then() {
            at.sent.includes('"Name","Place","Notes","Why it was left out"') ||
                at.sent.includes("Name,Place,Notes,Why it was left out")
            at.afterRight == "1,1,2"
            at.whole.rows[2].startsWith("May be here already: It looks like “Kayak”, added from a list on ")
            at.whole.rows[3] == "Here already: Tent"
            at.afterWhole == "1,1,2"
            at.turned.rows[2] == "Here already: Cup"
            at.turned.rows[3].startsWith("May be here already")
            countOf("Tent") == 2
            at.chosen.rows[2].startsWith("May be here already")
        }
    }
)

feature(
    "letters that a mark makes another keep two things apart, a dash says nothing, and a room in a shed is not a room of both their names",
    {
        when() {
            const list = [
                "Name,Place,Box,Maker",
                "カラス,-,-,–",
                "ガラス,,,",
                "Rake,Shed / Loft,,",
                "Pots,Shed Loft,,",
                "Fork,garáge,,"
            ]
            at.marks = brings("BOB", file(...list), {newPlaces: "make"})
            // UTF-16 that does not say so
            const wide = isBig =>
                Array.from("Name;Notes\r\nSäge;Küche\r\n").flatMap(sign => {
                    const two = [sign, "\u0000"].map((_, at) => String.fromCharCode((sign.charCodeAt(0) >> (8 * at)) & 255))
                    return isBig ? two.reverse() : two
                })
            at.wide = [false, true].map(isBig => looks("BOB", uploadedFile("wide.csv", wide(isBig).join(""), "text/csv", true)))
            adds("BOB", at.wide[1].importId)
        },
        then() {
            at.marks.rows[2] == "Will be added"
            at.marks.rows[3] == "Will be added"
            named("カラス").manufacturerName == null
            at.marks.check.missingPlacesText.includes("Shed · Loft, Shed Loft")
            named("Rake").facilityId != named("Pots").facilityId
            rows("mantle.facility.Facility", {facilityId: named("Rake").facilityId})[0].facilityName == "Loft"
            rows("mantle.facility.Facility", {facilityId: named("Pots").facilityId})[0].facilityName == "Shed Loft"
            named("Fork").facilityId == at.garage
            at.wide[0].check.rowList[0].name == "Säge"
            named("Säge").comments == "Küche"
        }
    }
)

feature(
    "an import that was interrupted says how far it came and goes on at once, and a run that another one took over adds nothing more",
    {
        when() {
            at.broken = looks("BOB", file("Name", "Step one", "Step two", "Step three"))
            const key = own(at.broken.importId)
            const begins = () => store("BOB", SERVICES + "start#Import", {...key, choicesText: "{}"}).runKey
            const first = begins()
            const put = (runKey, rowNumber, assetName) =>
                store("BOB", SERVICES + "add#Thing", {...key, runKey, rowNumber, values: {assetName}})
            put(first, 2, "Step one")
            at.halfway = done("BOB", key.importId)
            const second = begins()
            at.stopped = put(first, 3, "Step two").isStopped
            const late = {...key, runKey: first}
            const values = {boxName: "Late box", facilityId: at.garage}
            at.stoppedBox = store("BOB", SERVICES + "add#Box", {...late, values}).isStopped
            const placeList = [{placeName: "Late room"}]
            at.stoppedPlace = store("BOB", SERVICES + "add#Places", {...late, parentFacilityId: at.home, placeList}).isStopped
            at.foreign = inAuto("CAROL", () => {
                ec.service
                    .sync()
                    .name(SERVICES + "start#Import")
                    .parameters(key)
                    .call()
            }).error
            put(second, 3, "Step two")
            adds("BOB", key.importId)
            at.whole3 = done("BOB", key.importId)
            adds("BOB", key.importId)
            at.source = rows(IMPORT, {importId: key.importId})[0]
            at.stillSecond = put(second, 4, "Step four").isStopped
        },
        then() {
            words(at.halfway) == "1 of 3 rows are added so far."
            at.halfway.isBegun
            at.halfway.mayTakeBack
            at.stopped == true
            at.stoppedBox == true
            at.stoppedPlace == true
            rows("mantle.product.asset.Container", {description: "Late box"}).length == 0
            rows("mantle.facility.Facility", {facilityName: "Late room"}).length == 0
            at.foreign.includes("That is not there any more")
            counts("Step one", "Step two", "Step three", "Step four") == "1,1,1,0"
            words(at.whole3) == "3 things are added."
            rows(THING, {importId: at.broken.importId}).length == 3
            at.source.sourceText == null
            at.source.draftText == null
            at.stillSecond == true
        }
    }
)

feature(
    "what was changed since stays when an import is taken back, also where who made it did that, and the page deletes what is kept of it",
    {
        when() {
            at.back = brings(
                "BOB",
                file(
                    "Name",
                    "Plain thing",
                    "Own change",
                    "Given away",
                    "Changed by Carol",
                    "Own file",
                    "Own note",
                    "Note by Carol"
                )
            )
            const change = (name, assetName, service, more) => {
                const {assetId} = named(assetName)
                const {revision} = store(name, "get#Belonging", {assetId}).belonging
                store(name, service, {assetId, expectedRevision: revision, ...more})
            }
            change("BOB", "Own change", "store#Belonging", {comments: "mine"})
            change("CAROL", "Changed by Carol", "store#Belonging", {comments: "hers"})
            change("BOB", "Given away", "retire#Belonging", {endReasonEnumId: "AerGivenAway"})
            // a file and notes change nothing of the record itself
            const photoFile = uploadedFile("own.txt", "mine", "text/plain")
            const files = ec.resource.script("component://mr-mantle/service/mantle/record/RecordContent.js")
            inAuto("BOB", () => files.create(ASSET, named("Own file").assetId, {contentFile: photoFile}))
            at.ownNote = named("Own note").assetId
            at.notes = [
                ["BOB", at.ownNote],
                ["CAROL", named("Note by Carol").assetId]
            ].map(([name, recordId]) =>
                visit(
                    name,
                    go => go.post("HomeAndAuto/Chatter/logNote", {recordEntity: ASSET, recordId, body: "<p>Said</p>"}).error || ""
                )
            )
            at.backPage = visit("BOB", go => {
                go.post(DONE + "/takeBack", {importId: at.back.importId})
                return go.page(DONE, {importId: at.back.importId})
            })
            at.backDone = done("BOB", at.back.importId)
            visit("CAROL", go => go.post(DONE + "/forget", {importId: at.back.importId}))
            at.kept = rows(IMPORT, {importId: at.back.importId}).length
            visit("BOB", go => go.post(DONE + "/forget", {importId: at.back.importId}))
        },
        then() {
            counts("Plain thing", "Own change", "Given away", "Changed by Carol") == "0,1,1,1"
            counts("Own file", "Own note", "Note by Carol") == "1,0,1"
            at.notes.join() == ","
            rows("mantle.party.communication.CommunicationEventRecord", {recordId: at.ownNote}).length == 0
            words(at.backDone) == "5 things are added. 2 things were taken back."
            at.kept == 1
            rows(IMPORT, {importId: at.back.importId}).length == 0
            rows(THING, {importId: at.back.importId}).length == 0
            countOf("Own change") == 1
        }
    }
)

feature("what is kept of an import is gone after seven days, done or not, and nothing of it is shown even before the job comes", {
    when() {
        at.never = looks("BOB", file("Name,Price", "Never added,500"))
        at.old = brings("CAROL", file("Name,Bought on", "Old thing,", "Left thing,never"))
        // made anew with an earlier date, as the date a record was made is never changed
        const age = (importId, days) =>
            kit.system(() => {
                const [made, added] = [IMPORT, THING].map(entity => rows(entity, {importId}).map(row => row.getMap()))
                for (const {assetId} of added) call("delete#" + THING, {importId, assetId})
                call("delete#" + IMPORT, {importId})
                const old = ec.entity.makeValue(IMPORT)
                old.setAll(made[0])
                old.set("createdDate", new Date(Date.now() - days * 86400000))
                old.create()
                added.forEach(row => kit.make(THING, row))
            })
        age(at.never.importId, 6)
        age(at.old.importId, 8)
        // as the job does: for nobody
        const cleans = () => {
            logout()
            call(SERVICES + "clean#Imports")
        }
        at.young = inAuto("BOB", () => pages.checkForm(at.never.importId)).failure
        // Tools' export leaves the record out for an administrator who may make no full backup, and has other records; for one who
        // may, it is that backup
        const exported = (name, entityNames) =>
            visit(name, go => go.text("tools/Data/Export/EntityExport", {entityNames, output: "browser", fileType: "XML"}), null)
        kit.system(() => {
            const userGroupId = id("TOOLS")
            kit.person("TOM", true)
            kit.make("moqui.security.UserGroup", {userGroupId, description: "Tools without the right to a full backup"})
            kit.make("moqui.security.UserGroupMember", {userGroupId, userId: id("TOM"), fromDate: 0})
            kit.make("moqui.security.ArtifactAuthz", {
                ...{artifactAuthzId: userGroupId, userGroupId, artifactGroupId: "TOOLS_APP"},
                ...{authzTypeEnumId: "AUTHZT_ALWAYS", authzActionEnumId: "AUTHZA_ALL"}
            })
        })
        at.exported = [IMPORT, "mantle.party.HouseholdProfile"].map(entityName => exported("TOM", entityName))
        at.backup = exported("ADA", IMPORT)
        at.hidden = done("CAROL", at.old.importId).failure
        cleans()
        at.remains = [at.never, at.old].map(({importId}) => rows(IMPORT, {importId}).length)
        age(at.never.importId, 8)
        cleans()
    },
    then() {
        !at.young
        !at.exported[0].includes("Never added")
        !at.exported[0].includes(at.never.importId)
        at.exported[1].includes(id("JONES"))
        at.backup.includes("Never added")
        at.hidden == "Choose the file first."
        at.remains.join() == "1,0"
        rows(IMPORT, {importId: at.never.importId}).length == 0
        countOf("Old thing") == 1
        rows("moqui.service.job.ServiceJob", {jobName: "clean_BelongingImports"})[0].paused == "N"
    }
})

feature("who leaves the household goes on with no import there, sees nothing of it, and a label of it leads them nowhere", {
    when() {
        at.leaver = looks("CAROL", file("Name,Price", "Leaver lamp,77", "Leaver rug,"))
        const key = own(at.leaver.importId)
        const {runKey} = store("CAROL", SERVICES + "start#Import", {...key, choicesText: "{}"})
        const put = (rowNumber, assetName) => ({...key, runKey, rowNumber, values: {assetName}})
        store("CAROL", SERVICES + "add#Thing", put(2, "Leaver lamp"))
        const {assetId} = named("Leaver lamp")
        const mark = ec.resource.script("component://mr-home/service/ironstone/home/BelongingLabels.js").markOf(id("JONES"))
        at.left = kit.as("CAROL", "ironstone.home.PeopleServices.leave#Household", {householdPartyId: id("JONES")}).error || ""
        at.goesOn = kit.as("CAROL", SERVICES + "add#Thing", put(3, "Leaver rug")).error || ""
        at.leaverPages = visit("CAROL", go => [
            go.page(DONE, {importId: key.importId}),
            go.page("HomeAndAuto/Belongings/Import/File"),
            go.post(DONE + "/goOn", {importId: key.importId}).error || "",
            go.page("HomeAndAuto/Label", {assetId, mark})
        ])
    },
    then() {
        at.left == ""
        at.goesOn != ""
        counts("Leaver lamp", "Leaver rug") == "1,0"
        at.leaverPages.every(page => !page.includes("Leaver") && !page.includes("list.csv"))
    }
})
