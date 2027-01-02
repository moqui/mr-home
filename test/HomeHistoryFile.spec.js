// The history of a thing or vehicle as a file (plan/design-home-auto.md §13; service/ironstone/home/BelongingPaper.js, screen/HomeAndAuto/Belongings/BelongingDetail/History.xml): all of what the page shows the person, what it
// cost only where they ask and may see that, and no number of a paper; a cell that a spreadsheet would run is text. Bob organizes the Jones household, Sam is a child with Home & Auto, Gus a guest, and Carol organizes the Smiths too.
// Run: ./moq test mr-home --spec HomeHistoryFile
const kit = ec.resource.script("component://mr-home/test/HomeSpecLib.js").lib({prefix: "HHK", call, login, signedInAgo})
const {id, system} = kit
const {walk, has} = ec.resource.script("component://mr-home/test/HomeWalkLib.js")
const {visit} = walk({...kit, login, logout, call, home: id("JONES")})
const {people, inAuto, store} = ec.resource.script("component://mr-home/test/HomeBelongingFixture.js").belongings(kit)
const lib = ec.resource.script("component://mr-mantle/service/mantle/ledger/EntityLib.js")
const today = () => ec.resource.script("component://mr-home/service/ironstone/home/Chores.js").todayIn(id("JONES"))
const VEHICLE = "HomeAndAuto/Vehicles/VehicleDetail/History"
const THING = "HomeAndAuto/Belongings/BelongingDetail/History"
const TOLD = ["HHKVIN", "=1+1 brake pads", "Gasoline", "Insurance", "HHKPOLICY", "18,500", "It is noted", "24,680"]
const at = {}
const paperOf = (name, withPrices, household) =>
    inAuto(
        name,
        () =>
            ec.resource
                .script("component://mr-home/service/ironstone/home/BelongingPaper.js")
                .paper({assetId: at.car, withPrices}),
        household
    )

spec({
    setupSpec() {
        Object.assign(at, people())
        at.car = store("BOB", "store#Belonging", {
            ...{assetName: "Red <b> car", classEnumId: "AsClsPassengerVeh", licensePlate: "HHK 7", vin: "HHKVIN"},
            ...{facilityId: at.garage, acquireCost: "18500", acquireCostUomId: "USD"}
        }).assetId
        store("BOB", "record#AssetReading", {assetId: at.car, meterValue: "24680"})
        store("BOB", "store#AssetEnergyEntry", {
            ...{assetId: at.car, energyTypeEnumId: "AenGasoline", quantity: "40", quantityUomId: "VLIQ_L", isFull: "Y"},
            operationKey: "hhk-1"
        })
        store("BOB", "store#AssetPaper", {
            ...{assetId: at.car, registrationTypeEnumId: "ArtInsurance", registrationNumber: "HHKPOLICY"},
            ...{thruDay: lib.addDays(today(), 12), operationKey: "hhk-2"}
        })
        store("BOB", "ironstone.home.RepairServices.record#ServiceDone", {assetId: at.car, what: "=1+1 brake pads"})
    }
})

feature("a file has the whole history for who sees the page, with what the thing cost only where they ask and may see it", {
    when() {
        const files = name =>
            visit(name, go => {
                const csv = more => go.file(VEHICLE, {assetId: at.car, ...more})
                const kind = more => String(go.headers(VEHICLE + "/historyPdf", {assetId: at.car, ...more}, "Content-Type")[0])
                return {plain: csv(), priced: csv({withPrices: "Y"}), kind: kind(), page: go.page(VEHICLE, {assetId: at.car})}
            })
        const [bob, sam] = [files("BOB"), files("SAM")]
        return {
            bob,
            plain: has(bob.plain, ...TOLD),
            priced: has(bob.priced, ...TOLD),
            sams: [has(sam.plain, ...TOLD), has(sam.priced, ...TOLD), sam.kind].join(" "),
            offers: [bob, sam].map(({page}) => has(page, "Save as a file", "PDF with what it cost", "CSV with what it cost")),
            firstDay: bob.plain.includes(today()),
            papers: ["BOB", "SAM"].flatMap(name => [paperOf(name), paperOf(name, "Y")]).map(({page}) => has(page, ...TOLD)),
            named: has(paperOf("BOB").page, "Red &lt;b&gt; car", "<b>", "Model", "HHK 7", "Yesterday", "Today", "size:A4")
        }
    },
    then({bob, plain, priced, sams, offers, firstDay, papers, named}) {
        plain == "=1+1 brake pads,Gasoline,Insurance,24,680"
        priced == "=1+1 brake pads,Gasoline,Insurance,18,500,It is noted,24,680"
        bob.plain.includes("'=1+1 brake pads") == true
        bob.kind.startsWith("application/pdf") == true
        // who does not see all repairs has none here either
        sams == `Gasoline,Insurance,24,680 Gasoline,Insurance,24,680 ${bob.kind}`
        offers == ["Save as a file,PDF with what it cost,CSV with what it cost", "Save as a file"]
        firstDay == true
        papers[0] == "HHKVIN," + plain
        papers[1] == "HHKVIN," + priced
        papers[2] == "HHKVIN,Gasoline,Insurance,24,680"
        papers[3] == papers[2]
        named == "Red &lt;b&gt; car,HHK 7,size:A4"
    }
})

feature("nobody gets a file of a thing that they do not see, and a long history is there whole", {
    when() {
        const box = store("BOB", "store#Belonging", {assetName: "Drill", facilityId: at.garage}).assetId
        system(() => {
            for (let i = 1; i <= 130; i++)
                kit.make("mantle.product.maintenance.AssetMeter", {
                    ...{assetId: box, productMeterTypeId: "PdMtrMotorTime", meterValue: i},
                    readingDate: new Date(Date.now() - (i + 2) * 86400000)
                })
        })
        const asked = (go, more = {}) =>
            [
                has(go.file(VEHICLE, {assetId: at.car, ...more}), ...TOLD),
                String(go.headers(VEHICLE + "/historyPdf", {assetId: at.car, ...more}, "Content-Type")[0]).startsWith(
                    "application/pdf"
                )
            ].join()
        return {
            smiths: visit("CAROL", go => asked(go), id("SMITH")),
            gus: visit("GUS", go => asked(go)),
            long: visit("BOB", go => go.file(THING, {assetId: box}))
                .trim()
                .split("\n").length
        }
    },
    then({smiths, gus, long}) {
        smiths == ",false"
        gus == ",false"
        // the head, the readings and that it was added
        long == 132
    }
})
