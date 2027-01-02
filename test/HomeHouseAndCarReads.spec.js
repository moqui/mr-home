// What the layer House & car of a calendar (service/ironstone/home/CalendarLayerEvents.js) makes of records that are not as they mostly are: a care plan that cannot be worked out, a contact whose visit is in the
// calendar, a thing that left or has no name, and the days when the clocks change. Who sees what, and what stays one event, is HomeHouseAndCarDays. Run: ./moq test mr-home --spec HomeHouseAndCarReads
const kit = ec.resource.script("component://mr-home/test/HomeSpecLib.js").lib({prefix: "HDP", call, login, signedInAgo})
const {id, change, rows, system} = kit
const {at, store, reported, presses, calls, visits, changeVisit, setUp} = ec.resource
    .script("component://mr-home/test/HomeRepairFixture.js")
    .repairing(kit)
const {addDays} = ec.resource.script("component://mr-mantle/service/mantle/ledger/EntityLib.js")
const {ask, service, day, turn, phone, onPhone, found, page, onPage} = ec.resource
    .script("component://mr-home/test/HomeLayerFixture.js")
    .layers(kit, "HomeHouseAndCar", "HomeAndAuto", login)
const TERM = "mantle.work.maintenance.MaintenanceScheduleTerm"
const ASSET = "mantle.product.asset.Asset"
const plan = (name, more) => store("BOB", "mantle.work.CarePlanServices.store#CarePlan", {name, ...more}).maintenanceScheduleId
const YEAR = {intervalQuantity: 12, intervalUomId: "TF_mon"}
const thing = (assetName, classEnumId) => store("BOB", "store#Belonging", {assetName, classEnumId}).assetId
// the term of a plan with other values, as no page writes it
const broken = (maintenanceScheduleId, values) => {
    const {maintenanceScheduleTermId, ...was} = rows(TERM, {maintenanceScheduleId})[0].getMap()
    const write = these => system(() => change(TERM, {maintenanceScheduleTermId, ...these}))
    write(values)
    return () => write(Object.fromEntries(Object.keys(values).map(name => [name, was[name]])))
}
// what the page has of it and what it names as not read
const shown = (name, home) =>
    ask(name, home, () => {
        const {eventList, failedSources} = service("ironstone.commons.CalendarServices.get#CalendarEvents", {
            ...{start: day(-30), end: day(300), projectionIds: "HomeHouseAndCar"}
        })
        const titles = Array.from(eventList)
            .filter(event => event.kind === "projection")
            .map(event => event.title)
            .sort()
        return [titles.join(" | "), Array.from(failedSources || []).join()]
    })

spec({
    stepwise: true,
    setupSpec() {
        setUp()
        at.car = thing("Car", "AsClsPassengerVeh")
        at.van = thing("Van", "AsClsPassengerVeh")
        at.belt = plan("Belt", {assetId: at.car, ...YEAR, firstDueDay: day(20)})
        at.gutters = plan("Gutters", {facilityId: at.garage, ...YEAR, firstDueDay: day(30)})
        at.brakes = plan("Brakes", {assetId: at.van, ...YEAR, firstDueDay: day(40)})
        // nobody has read its meter yet
        at.wax = plan("Wax", {assetId: at.van, meterIntervalQuantity: "5000"})
        store("BOB", "store#AssetPaper", {
            ...{assetId: at.van, description: "Insurance", registrationTypeEnumId: "ArtOther"},
            ...{thruDay: day(15), operationKey: "hdp-insurance"}
        })
        for (const name of ["BOB", "CAROL"]) turn(name, "JONES")
    }
})

feature("care says which thing or place it is for, and one that waits for a reading has no day and fails nothing", {
    when() {
        return {phone: onPhone("BOB"), page: shown("BOB", "JONES")}
    },
    then({phone, page}) {
        phone == "Belt · Car | Brakes · Van | Gutters · Garage | Insurance of Van ends"
        page == [phone, ""]
    }
})

feature("a care plan that cannot be worked out fails a phone, and the page shows the rest and names the layer", {
    when() {
        const rest = "Brakes · Van | Gutters · Garage | Insurance of Van ends"
        const read = () => ({
            phones: [phone("BOB").error, phone("CAROL").error],
            jones: shown("BOB", "JONES"),
            smiths: shown("CAROL", "SMITH")
        })
        const mend = broken(at.belt, {intervalQuantity: 0})
        const during = read()
        mend()
        // one that is due in a year with no date is later than any calendar, and no failure
        const mendIt = broken(at.belt, {firstDueLocal: null, baselineDate: new Date(), intervalQuantity: 99999999})
        const far = read()
        mendIt()
        return {rest, during, far, after: onPhone("BOB")}
    },
    then({rest, during, far, after}) {
        during.phones == ["failed", "failed"]
        during.jones == [rest, "House & car"]
        during.smiths == ["", ""]
        far.jones == [rest, ""]
        far.phones == [null, null]
        after == "Belt · Car | " + rest
    }
})

feature(
    "a repair that a contact comes for on its day is there by the visit alone, until somebody moves the visit to another day",
    {
        when() {
            const ids = reported("BOB", "Roof")
            const {workEffortId} = calls(ids, {day: day(5)})
            const before = found("BOB", "Roof").day
            calls(ids, {day: day(5), time: "9:30", inCalendar: "Y"})
            const during = [onPage("BOB", "JONES", 0, 10), onPhone("BOB").includes("Roof"), visits(workEffortId)]
            const event = rows("mantle.work.effort.WorkEffortRecord", {recordId: workEffortId})[0].workEffortId
            changeVisit(event, {
                estimatedStartDate: new Date(Date.parse(day(6) + "T18:00:00Z")),
                estimatedCompletionDate: new Date(Date.parse(day(6) + "T19:00:00Z"))
            })
            const moved = found("BOB", "Roof").day
            presses("BOB", "drop#Repair", ids, {reasonEnumId: "McrNotNeeded"})
            return {before, during, moved, after: onPhone("BOB").includes("Roof")}
        },
        then({before, during, moved, after}) {
            before == day(5)
            during == ["", false, day(5) + " 09:30 on"]
            moved == day(5)
            after == false
        }
    }
)

feature(
    "a thing with no name is called by what it is, in the calendar and with its papers, and one that left takes its care and papers with it",
    {
        when() {
            // past the services, which end its plans as it leaves
            const written = values =>
                system(() => {
                    const row = ec.entity.find(ASSET).condition({assetId: at.van}).one()
                    for (const [name, value] of Object.entries(values)) row.set(name, value)
                    row.update()
                })
            const wasStatus = rows(ASSET, {assetId: at.van})[0].statusId
            written({assetName: null})
            const unnamed = onPhone("BOB")
            const {paperList} = store("BOB", "find#AssetPapers", {assetId: at.van})
            // as it is when its plans and papers were left behind
            written({assetName: "Van", statusId: "AstDeactivated"})
            const gone = onPhone("BOB")
            written({statusId: wasStatus})
            return {
                unnamed,
                said: paperList[0].assetName,
                gone,
                kind: rows("moqui.basic.Enumeration", {enumId: "AsClsPassengerVeh"})[0].description
            }
        },
        then({unnamed, said, gone, kind}) {
            unnamed == `Belt · Car | Brakes · ${kind} | Gutters · Garage | Insurance of ${kind} ends`
            said == kind
            gone == "Belt · Car | Gutters · Garage"
        }
    }
)

feature("on the days when the clocks change each is on its own day and ends with the next, for a phone and on the page", {
    when() {
        const offset = date => ec.l10n.format(new Date(date + "T12:00:00Z"), "XXX", null, "America/Chicago")
        const changes = Array.from({length: 360}, (_, index) => day(index + 1)).filter(
            each => offset(each) !== offset(addDays(each, -1))
        )
        const around = changes.flatMap(each => [-1, 0, 1].map(more => addDays(each, more)))
        for (const each of around) {
            const ids = reported("BOB", "Fix " + each)
            presses("BOB", "take#Repair", ids, {day: each})
            plan("Care " + each, {assetId: at.car, ...YEAR, firstDueDay: each})
        }
        const own = list => Array.from(list).filter(each => /^(Fix|Care) /.test(each.title))
        const isRight = ({title, day: start, end}) => title.split(" ")[1] === start && end === addDays(start, 1)
        const onPages = changes.flatMap(each => {
            const from = Math.round((Date.parse(each) - Date.parse(day(0))) / 86400000)
            return own(page("BOB", "JONES", from, from)).map(event => [
                event.title.split(" ")[1] === each,
                event.start,
                event.end
            ])
        })
        const objects = own(phone("BOB").objects)
        return {
            changes: changes.length,
            count: objects.length,
            wrong: objects.filter(each => !isRight(each)),
            pages: onPages.map(([isOwn, start, end]) => isOwn && end === addDays(start, 1))
        }
    },
    then({changes, count, wrong, pages}) {
        changes == 2
        count == 12
        wrong == []
        pages == [true, true, true, true]
    }
})
