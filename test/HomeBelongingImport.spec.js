// Belongings brought in from a CSV file (plan/design-home-auto.md §6.5, §13 BelongingImport; service/ironstone/home/BelongingImport.js, screen/HomeAndAuto/Belongings/Import.xml and Imported.xml): the columns,
// what is wrong with a row, places and boxes that are made when the person says so, the same file again, and taking it back; and that it is for nobody who may not add belongings. How a file is read is in
// HomeImportFiles.spec.js. Bob organizes the Jones household, Carol is a member of it and organizes the Smiths', Sam is a child with the app, Gus a guest without it, Pat works for Bob Jones
// Consulting and is of no household, and Ada runs the server and has no organization.
// Run: ./moq test mr-home --spec HomeBelongingImport
const kit = ec.resource.script("component://mr-home/test/HomeSpecLib.js").lib({prefix: "HQW", call, login, signedInAgo})
const {id, rows, as, memberId} = kit
const {walk, has} = ec.resource.script("component://mr-home/test/HomeWalkLib.js")
const {visit} = walk({...kit, login, logout, call, home: id("JONES")})
const {people, inAuto, store, ASSET, BOX} = ec.resource
    .script("component://mr-home/test/HomeBelongingFixture.js")
    .belongings({...kit, make: kit.make})
const pages = ec.resource.script("component://mr-home/service/ironstone/home/BelongingImport.js")
const IMPORT = "HomeAndAuto/Belongings/Import/"
const DONE = "HomeAndAuto/Belongings/Imported"
const {isVehicle} = ec.resource.script("component://mr-mantle/service/mantle/product/BelongingMeters.js")
const at = {}
const file = (...lines) => uploadedFile("list.csv", lines.join("\r\n"), "text/csv")
const things = (home = "JONES") => rows(ASSET, {ownerPartyId: id(home)})
const named = name => things().find(row => row.assetName === name)
const count = home => things(home).length
// What the steps answer to somebody, in one session: the file, the columns that were found out or are given, and the look at the rows
function looks(name, listFile, columns = {}, more = {}, home = "JONES") {
    return inAuto(
        name,
        () => {
            const saved = pages.saveFile({importId: null, listFile, characterSet: ""})
            const importId = saved?.importId
            if (!importId) return {refused: true}
            const {values} = pages.columnsForm(importId)
            const mapped = Object.fromEntries(
                Object.keys(pages.TARGETS).map(field => [field, columns[field] ?? values["of_" + field]])
            )
            pages.saveColumns({...values, importId, currencyUomId: "USD", columns: mapped, ...more})
            return {importId, values, check: pages.checkForm(importId)}
        },
        home
    )
}
const states = ({check}) =>
    Object.fromEntries(Array.from(check.rowList, row => [row.rowNumber, row.stateText + (row.whyText ? ": " + row.whyText : "")]))
const adds = (name, importId, choices = {}) =>
    visit(name, go => ({
        error: go.post(IMPORT + "Check/add", {importId, ...choices}).error || "",
        page: go.page(DONE, {importId})
    }))
const done = (name, importId) => inAuto(name, () => pages.done(importId))

spec({
    stepwise: true,
    setupSpec() {
        Object.assign(at, people())
        at.box = store("BOB", "store#Box", {boxName: "Winter", facilityId: at.garage}).containerId
        at.before = count()
    },
    cleanup() {
        ec.message.clearErrors()
    }
})

feature("the columns are found by their names, every row is looked at, and one that is wrong stops no other", {
    when() {
        at.list = [
            "ID,Item,Location,Box,Category,Owner,Qty,Brand,Serial,Purchase date,Price,Plate,Remarks",
            'A1,Drill <b>x</b>,Garage,,Tool,,2,"Bore, Inc.",S-1,03/25/2024,"$1,349.50",,Keep dry',
            "A2,Hats,,Winter,,Nobody Known,,,,,,,",
            "A3,,Garage,,,,,,,,,,=1+1",
            "A4,Old lamp,,,Gadgets,,,,,13/32/2024,,,",
            "A5,Van,,,Car,,,,,,,AB 123,",
            "A6,Cart,,,Tool,,,,,,,CD 456,",
            "A7,Tent,Cellar,,,,,,,,,,",
            "A8,Hose,Attic,Winter,,,,,,,,,",
            "A1,Saw,,,,,,,,,,,",
            "A9,Rope,,,,,,,,,12.345,,",
            "A10,'=SUM(A1),,,,,,,,,,,"
        ]
        at.look = looks("BOB", file(...at.list))
        at.unchanged = count()
    },
    then() {
        at.look.values.of_reference == "0"
        at.look.values.of_assetName == "1"
        at.look.values.of_place == "2"
        at.look.values.of_acquireCost == "10"
        at.look.values.dayOrder == "mdy"
        states(at.look)[2] == "Will be added"
        states(at.look)[3].includes("Nobody of the household is “Nobody Known”")
        states(at.look)[4].includes("It has no name")
        states(at.look)[5].includes("“13/32/2024” under Bought on is no day")
        states(at.look)[6] == "Will be added"
        states(at.look)[7].includes("Give its kind, such as Car")
        states(at.look)[8] == "No such place or box"
        states(at.look)[9].includes("stands at Garage, and not where this row says")
        states(at.look)[10] == "Will be added: Row 2 has the same number, A1"
        states(at.look)[11].includes("“12.345” is not clear as what it cost")
        states(at.look)[12] == "Will be added"
        at.unchanged == at.before
    }
})

feature("what is clear is added as the rows say, the others are named with why, and the file is deleted", {
    when() {
        at.run = adds("BOB", at.look.importId)
        at.drill = named("Drill <b>x</b>")
        at.result = done("BOB", at.look.importId)
        at.left = visit("BOB", go => go.file(DONE + "/leftOut", {importId: at.look.importId}))
        at.again = adds("BOB", at.look.importId)
        at.source = inAuto("BOB", () => pages.checkForm(at.look.importId)).failure
    },
    then() {
        at.run.error == ""
        count() == at.before + 5
        !!named("Saw")
        at.drill.facilityId == at.garage
        at.drill.classEnumId == "AsClsTool"
        at.drill.serialNumber == "S-1"
        String(at.drill.acquireCost) == "1349.5"
        new Date(Number(at.drill.acquiredDate)).toISOString().slice(0, 10) == "2024-03-25"
        named("Hats").containerId == at.box
        isVehicle(named("Van").classEnumId)
        !!named("=SUM(A1)")
        !named("Hose")
        at.result.countList[0].words == "5 things are added."
        at.result.leftList.length == 6
        at.run.page.includes("Drill") == false
        // the file of those left out: as they were, with why, and nothing in it that a spreadsheet would calculate
        at.left.replace("\ufeff", "").startsWith("ID,Item,Location")
        at.left.split("\r\n")[0].endsWith("Why it was left out")
        at.left.includes("A7,Tent,Cellar")
        at.left.includes("'=1+1")
        !/(^|,)"?=1/m.test(at.left)
        rows("ironstone.home.BelongingImport", {importId: at.look.importId})[0].sourceText == null
        at.again.error == ""
        at.source == "Choose the file first."
    }
})

feature("the same file again adds nothing twice and changes nothing, also with other words in a row that has a number", {
    when() {
        const changed = at.list.map(line =>
            line.replace("A2,Hats,,Winter", "A2,Hats,Garage,").replace(",13/32/2024,", ",12/31/2024,")
        )
        at.second = looks("BOB", file(...changed))
        at.secondRun = adds("BOB", at.second.importId)
        // a list without numbers: two rows that say the same are two things, and the list again is none
        const plain = file("Name,Notes", "Chair,", "Chair,")
        at.chairs = [1, 2].map(() => {
            const {importId} = looks("BOB", plain)
            adds("BOB", importId)
            return things().filter(row => row.assetName === "Chair").length
        })
    },
    then() {
        states(at.second)[2] == "Here already"
        states(at.second)[3] == "Here already"
        states(at.second)[5].includes("Will be added")
        things().filter(row => row.assetName === "Hats").length == 1
        !!named("Old lamp")
        at.chairs.join() == "2,2"
    }
})

feature("places and boxes that are not here are made only when the person says so, and each once", {
    when() {
        const list = ["Name,Place,Box", "Sled,Shed / Loft,", "Skis,Shed / Loft,77", "Poles,,77", "Wax,,Small parts"]
        const placeCount = () => rows("mantle.facility.Facility", {ownerPartyId: id("JONES")}).length
        at.places = [placeCount()]
        const ask = () => looks("BOB", file(...list))
        at.asked = ask()
        at.leave = adds("BOB", at.asked.importId)
        at.leftCount = done("BOB", at.asked.importId).leftList.length
        at.places.push(placeCount())
        at.made = ask()
        adds("BOB", at.made.importId, {newPlaces: "make", newBoxes: "make"})
        at.places.push(placeCount())
        at.madeDone = done("BOB", at.made.importId)
        at.without = ask()
        adds("BOB", at.without.importId, {newPlaces: "without", newBoxes: "without"})
        at.boxes = rows(BOX, {serialNumber: "77"}).filter(row => row.facilityId === named("Sled").facilityId)
    },
    then() {
        at.asked.check.missingPlacesText.includes("Shed · Loft")
        at.leftCount == 4
        at.places[1] == at.places[0]
        at.places[2] == at.places[0] + 2
        at.madeDone.countList[0].words == "3 things are added."
        at.madeDone.leftList[0].why.includes("no row says where it stands")
        at.boxes.length == 1
        named("Skis").containerId == at.boxes[0].containerId
        named("Poles").containerId == at.boxes[0].containerId
        !!named("Wax")
        !named("Wax").containerId
    }
})

feature(
    "lines that are pasted are a list too, prices are read as the file writes them, and the steps mean the one that is there where a terminal does not say which",
    {
        when() {
            at.pasted = visit("BOB", go => {
                const first = go.post(IMPORT + "File/save", {listText: "Name\tPlace\nPasted <i>bowl</i>\tGarage"}).error || ""
                const check = go.page(IMPORT + "Check")
                return [first, check, go.post(IMPORT + "Check/add").error || ""]
            })
            // as others write it: the file says itself how, and in which currency
            at.euros = looks("BOB", file("Name;Price;Bought on", "Vase;1.234,50 €;25.3.2024"), {}, {currencyUomId: "EUR"})
            adds("BOB", at.euros.importId)
            at.none = visit("BOB", go => go.post(IMPORT + "File/save", {listText: " "}).error || "")
            at.noCurrency = looks("BOB", file("Name,Price", "Bell,5"), {}, {currencyUomId: ""})
        },
        then() {
            at.pasted[0] == ""
            at.pasted[1].includes("Pasted <i>bowl</i>")
            at.pasted[2] == ""
            named("Pasted <i>bowl</i>").facilityId == at.garage
            at.none.includes("Choose the file first")
            at.noCurrency.error.includes("Say in which currency the prices are")
            at.euros.values.decimal == "comma"
            at.euros.values.dayOrder == "dmy"
            named("Vase").acquireCost == 1234.5
            named("Vase").acquireCostUomId == "EUR"
        }
    }
)

feature("an import is taken back by who made it, but for what somebody has changed since", {
    when() {
        at.tens = looks("BOB", file("Name", "Ten one", "Ten two", "Ten three"))
        adds("BOB", at.tens.importId)
        const {assetId} = named("Ten two")
        const {revision} = store("CAROL", "get#Belonging", {assetId}).belonging
        store("CAROL", "store#Belonging", {assetId, comments: "Mine", expectedRevision: revision})
        visit("BOB", go => go.post(DONE + "/takeBack", {importId: at.tens.importId}))
        at.taken = done("BOB", at.tens.importId)
    },
    then() {
        !named("Ten one")
        !named("Ten three")
        !!named("Ten two")
        at.taken.countList.some(row => row.words === "2 things were taken back.")
    }
})

feature("nobody brings things into a household where they may not add them, or sees another's file", {
    when() {
        at.mine = looks("BOB", file("Name,Price", "Secret gift,500"))
        at.countBefore = [count(), count("SMITH")]
        at.sam = looks("SAM", file("Name", "Sams toy"))
        const importId = at.mine.importId
        const outside = name =>
            visit(name, go => [
                go.page(IMPORT + "Check", {importId}),
                go.page(IMPORT + "File"),
                go.post(IMPORT + "Check/add", {importId}).error || ""
            ])
        at.others = ["SAM", "CAROL", "GUS", "PAT", "ADA"].map(outside)
        // Carol's own in the Smiths' is no page of the Joneses
        at.smith = looks("CAROL", file("Name,Price", "Smith vase,20"), {}, {}, "SMITH")
        at.crossed = inAuto("CAROL", () => pages.checkForm(at.smith.importId)).failure
        at.countAfter = [count(), count("SMITH")]
        // whoever may not see what things cost is offered no column for it
        at.carolForm = looks("CAROL", file("Name,Price", "Plain bowl,20"))
    },
    then() {
        at.sam.error.includes("You may not change the household's belongings")
        at.others.every(pages => !pages.join().includes("Secret gift"))
        at.countAfter.join() == at.countBefore.join()
        at.crossed == "Choose the file first."
        at.carolForm.check.failure == null
    }
})

feature("who may add things and not see what they cost has no column for it, and may make no place", {
    when() {
        as("BOB", "ironstone.home.AccessServices.store#MemberCapability", {
            householdPartyId: id("JONES"),
            householdMemberId: memberId("SAM", "JONES"),
            userPermissionId: "MAINTENANCE_RESOURCE_EDIT",
            on: true
        })
        const list = file("Name,Price,Place", "Sams kite,20,Tree house")
        at.child = looks("SAM", list, {acquireCost: "1"})
        at.childRun = adds("SAM", at.child.importId, {newPlaces: "make"})
        at.childLeft = done("SAM", at.child.importId)
        at.childAgain = looks("SAM", list, {acquireCost: "1"})
        adds("SAM", at.childAgain.importId, {newPlaces: "without"})
    },
    then() {
        at.child.values.of_acquireCost == ""
        at.child.check.placeWays.map(row => row.key).join() == "leave,without"
        at.childLeft.leftList.length == 1
        named("Sams kite").acquireCost == null
        named("Sams kite").facilityId == null
        rows("mantle.facility.Facility", {facilityName: "Tree house"}).length == 0
    }
})
