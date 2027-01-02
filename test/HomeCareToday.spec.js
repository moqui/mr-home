// The care of a person's day (plan/design-home-auto.md §1.3, §8.4, §8.5; service/ironstone/home/RepairToday.js): care that is due or soon is there for anyone who may do it, whether the job has made its work or not, as many as
// the list of Care has; who takes it has it with what it needs; a meter that nobody read is asked for once. None of it counts on the badge until it is somebody's. Bob organizes the Jones household, Carol is a member of it and
// organizes the Smiths', Sam is a child with Home & Auto, Leo one without it and Ada is in no household. Run: ./moq test mr-home --spec HomeCareToday
const kit = ec.resource.script("component://mr-home/test/HomeSpecLib.js").lib({prefix: "HQC", call, login, signedInAgo})
const {id, rows} = kit
const {people, inAuto, store} = ec.resource.script("component://mr-home/test/HomeBelongingFixture.js").belongings(kit)
const [T, C] = ["ironstone.home.TodayServices.", "mantle.work.CarePlanServices."]
const SOURCES = [{service: "ironstone.home.RepairTodayServices.get#TodayItems", label: "Home & Auto", appKey: "HomeAndAuto"}]
const at = {}
const service = (name, parameters = {}) => ec.service.sync().name(name).parameters(parameters).call() || {}
const today = (home = "JONES") => ec.resource.script("component://mr-home/service/ironstone/home/Chores.js").todayIn(id(home))
const day = days => ec.resource.script("component://mr-mantle/service/mantle/ledger/EntityLib.js").addDays(today(), days)
const inDay = (name, body, home) => inAuto(name, body, home, "Today")
// "group: title, when, caption, keys"
const told = (name, home) => {
    const view = inDay(name, () => service(T + "get#TodayView", {sourceServiceNames: SOURCES}), home)
    const items = Array.from(view.groups || []).flatMap(group => Array.from(group.items, item => ({...item, group: group.key})))
    const keys = item => Array.from(item.actions || [], action => action.key).join("+")
    return {
        items,
        lines: items.map(item =>
            [item.group + ": " + item.title, item.whenText, item.caption, keys(item)].filter(Boolean).join(", ")
        )
    }
}
const itemOf = ({items}, title) => items.find(item => item.title === title)
const act = (name, item, actionKey, more = {}) =>
    inDay(name, () =>
        service(T + "act#TodayItem", {
            ...{itemKey: item.itemKey, title: item.title, appKey: "HomeAndAuto", actionKey, sourceServiceNames: SOURCES},
            expectedRevision: Array.from(item.actions).find(action => action.key === actionKey)?.revision,
            clientRef: ec.user.randomString(24),
            ...more
        })
    )
function badge(name, home) {
    const {today, overdue, error} = inDay(name, () => service(T + "get#ShellCounts").counts, home)
    return error || [today, overdue].join()
}
const plan = (name, more, who = "BOB", home = "JONES") =>
    store(who, C + "store#CarePlan", {name, ...more}, home).maintenanceScheduleId
const YEAR = {intervalQuantity: 1, intervalUomId: "TF_yr"}
const planNow = maintenanceScheduleId => store("BOB", C + "get#CarePlan", {maintenanceScheduleId}).plan

spec({
    stepwise: true,
    setupSpec() {
        Object.assign(at, people())
        at.car = store("BOB", "store#Belonging", {assetName: "Car", classEnumId: "AsClsPassengerVeh"}).assetId
        store("BOB", "record#AssetReading", {assetId: at.car, meterValue: "50000", readingDay: day(-3)})
        at.boat = store("BOB", "store#Belonging", {assetName: "Boat", classEnumId: "AsClsBoat"}).assetId
        at.wash = plan("Wash <b>it</b>", {...YEAR, assetId: at.car, lastDoneDay: day(-380)})
        at.filter = plan("Filter", {...YEAR, facilityId: at.garage, firstDueDay: day(5), leadDays: 7})
        at.belt = plan("Belt", {...YEAR, assetId: at.car, firstDueDay: day(6), leadDays: 7})
        at.oil = plan("Oil", {meterIntervalQuantity: 100, assetId: at.boat})
        at.grease = plan("Grease", {meterIntervalQuantity: 50, assetId: at.boat})
        plan("Later", {...YEAR, assetId: at.car})
        plan(
            "Gutters",
            {
                ...YEAR,
                firstDueDay: day(0),
                facilityId: rows("mantle.facility.Facility", {ownerPartyId: id("SMITH")})[0].facilityId
            },
            "CAROL",
            "SMITH"
        )
        // as the job makes it, some days before its day
        store("BOB", C + "make#CareWork", {maintenanceScheduleId: at.belt, expectedRevision: planNow(at.belt).revision})
    }
})

feature(
    "care is there for anyone before its job ran and after, as many as the list has, in each household by itself and for nobody who may not do it",
    {
        when() {
            const counts = home =>
                inAuto(
                    "CAROL",
                    () => {
                        const {dueCount, freeCount} = service(C + "count#CareDue")
                        const pages = ec.resource.script("component://mr-home/service/ironstone/home/CarePages.js")
                        return {text: [dueCount, freeCount, pages.find({show: "due"}).planListCount].join()}
                    },
                    home
                ).text
            const carol = told("CAROL")
            // in no household; no page of HOME opens for who runs the server, so its services are asked
            login(id("ADA"), kit.PASSWORD)
            const was = ec.artifactExecution.disableAuthz()
            let nobodys
            try {
                const [{items}, {today, late}] = ["get#TodayItems", "count#TodayItems"].map(name =>
                    service("ironstone.home.RepairTodayServices." + name)
                )
                nobodys = [items.length, today, late].join()
            } finally {
                if (!was) ec.artifactExecution.enableAuthz()
                login("john.doe")
            }
            return {
                nobodys,
                carol: carol.lines,
                bob: told("BOB").lines.length,
                smiths: told("CAROL", "SMITH").lines,
                failed: ["CAROL", "SAM", "LEO", "GUS"]
                    .map(name => inDay(name, () => service(T + "get#TodayView", {sourceServiceNames: SOURCES})))
                    .reduce((count, view) => count + Array.from(view.failedList || []).length, 0),
                others: ["SAM", "LEO", "GUS"].map(name => told(name).lines.length).join(),
                counts: [counts("JONES"), counts("SMITH")],
                badges: ["BOB", "CAROL", "SAM"].map(name => badge(name)).join(" "),
                // the reading stands for both plans that wait for it
                plansTold: carol.items.length + 1,
                urls: [itemOf(carol, "Wash <b>it</b>").url, Array.from(itemOf(carol, "Read the meter of Boat").actions)[0].url]
            }
        },
        then({nobodys, failed, carol, bob, smiths, others, counts, badges, plansTold, urls}) {
            carol.length == 4
            carol.some(line => line.startsWith("anyone: Wash <b>it</b>, Since ") && line.endsWith("Car, take")) == true
            carol.some(line => line.startsWith("anyone: Filter, ") && line.endsWith("Garage, take")) == true
            carol.some(line => line.startsWith("anyone: Belt, ") && line.endsWith("Car, take")) == true
            carol.some(
                line =>
                    line.startsWith("anyone: Read the meter of Boat, We need a first reading, ") &&
                    line.includes("Oil") &&
                    line.includes("Grease") &&
                    line.endsWith("reading")
            ) == true
            bob == 4
            smiths.length == 1
            smiths[0].startsWith("anyone: Gutters, Today, ") == true
            failed == 0
            others == "0,0,0"
            nobodys == "0,0,0"
            counts == ["5,5,5", "1,1,1"]
            plansTold == 5
            badges == "0,0 0,0 0,0"
            urls[0].includes("/HomeAndAuto/Care/CarePlanDetail?") == true
            urls[1].endsWith("&_openDialog=CareReadingDialog") == true
        }
    }
)

feature(
    "who takes care that has no work yet has it, with the next step; the others are told of it no more, and who came second changes nothing",
    {
        when() {
            const before = told("BOB")
            const taken = act("CAROL", itemOf(told("CAROL"), "Wash <b>it</b>"), "take")
            const second = act("BOB", itemOf(before, "Wash <b>it</b>"), "take")
            const sams = act("SAM", itemOf(before, "Filter"), "take")
            const {openWorkState, openWorkEffortId} = planNow(at.wash)
            const carols = told("CAROL")
            const made = {taken, second, sams, openWorkState, line: carols.lines.find(line => line.includes("Wash"))}
            const gone = told("BOB").lines.some(line => line.includes("Wash"))
            const badges = [badge("CAROL"), badge("BOB")].join(" ")
            // by days alone, so it is done with the press
            const start = act("CAROL", itemOf(carols, "Wash <b>it</b>"), "start")
            const done = act("CAROL", itemOf(told("CAROL"), "Wash <b>it</b>"), "done")
            const after = planNow(at.wash)
            return {...made, openWorkEffortId, gone, badges, start, done, after}
        },
        then({taken, second, sams, openWorkState, line, gone, badges, done, after}) {
            taken.message == "You do Wash <b>it</b>"
            second.message.startsWith("CAROL Jones has this now.") == true
            sams.error.length > 0
            openWorkState == "toDo"
            line.startsWith("earlier: Wash <b>it</b>, Since ") == true
            gone == false
            badges == "1,1 0,0"
            done.message == "Done: Wash <b>it</b>"
            after.state == "later"
            after.lastDoneDay == day(0)
        }
    }
)

feature("of more care than a day can show the rest is one line that leads to the list", {
    when() {
        for (let n = 0; n < 32; n++)
            plan("Care " + String(n).padStart(2, "0"), {...YEAR, assetId: at.car, lastDoneDay: day(-400)})
        const {items} = told("BOB")
        return {count: items.length, more: items.find(item => item.title.includes("more care plans"))}
    },
    then({count, more}) {
        // thirty with the work that nobody has, and the line
        count == 31
        more.title == "5 more care plans are due"
        more.url.endsWith("show=due") == true
    }
})
