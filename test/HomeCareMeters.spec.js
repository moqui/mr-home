// Care by one of two meters of a thing, a tractor that counts kilometers and hours (plan/design-home-auto.md §8.4; service/ironstone/home/Repairs.js): the page of its work, Today and Service done ask for the meter that the plan
// goes by, and the next time is counted from that. Bob organizes the Jones household. Run: ./moq test mr-home --spec HomeCareMeters
const kit = ec.resource.script("component://mr-home/test/HomeSpecLib.js").lib({prefix: "HQD", call, login, signedInAgo})
const {id} = kit
const {walk, has} = ec.resource.script("component://mr-home/test/HomeWalkLib.js")
const {visit} = walk({...kit, login, logout, call, home: id("JONES")})
const {people, inAuto, store, code} = ec.resource.script("component://mr-home/test/HomeBelongingFixture.js").belongings(kit)
const [C, R] = ["mantle.work.CarePlanServices.", "HomeAndAuto/Repairs/"]
const [ODOMETER, HOURS] = ["PdMtrOdometer", "PdMtrMotorTime"]
const at = {}
const day = days => {
    const today = ec.resource.script("component://mr-home/service/ironstone/home/Chores.js").todayIn(id("JONES"))
    return ec.resource.script("component://mr-mantle/service/mantle/ledger/EntityLib.js").addDays(today, days)
}
const planNow = maintenanceScheduleId => store("BOB", C + "get#CarePlan", {maintenanceScheduleId}).plan
const plan = (name, more) => store("BOB", C + "store#CarePlan", {name, assetId: at.tractor, ...more}).maintenanceScheduleId
const reading = (productMeterTypeId, meterValue, days) =>
    store("BOB", "record#AssetReading", {assetId: at.tractor, productMeterTypeId, meterValue, readingDay: day(days)})
// made, and Bob's
const take = maintenanceScheduleId =>
    store("BOB", "ironstone.home.RepairServices.take#Care", {
        maintenanceScheduleId,
        expectedRevision: planNow(maintenanceScheduleId).revision
    }).workEffortId
const revisionOf = workEffortId =>
    inAuto("BOB", () => {
        const {read, revisionOf} = ec.resource.script("component://mr-mantle/service/mantle/work/HouseholdRepairs.js")
        return {revision: revisionOf(read({workEffortId}))}
    }).revision
const today = () =>
    inAuto(
        "BOB",
        () => {
            const {items} = ec.service.sync().name("ironstone.home.RepairTodayServices.get#TodayItems").parameters({}).call()
            return {
                items: Array.from(items, item => ({title: item.title, keys: Array.from(item.actions, each => each.key).join()}))
            }
        },
        "JONES",
        "Today"
    ).items

spec({
    stepwise: true,
    setupSpec() {
        Object.assign(at, people())
        at.tractor = store("BOB", "store#Belonging", {assetName: "Tractor", classEnumId: "AsClsTractor"}).assetId
        store("BOB", "store#AssetMeterSetting", {assetId: at.tractor, meterUomId: "LEN_km", productMeterTypeId: ODOMETER})
        for (const [days, km, hours] of [
            [-9, "900", "100"],
            [-1, "1000", "210"]
        ]) {
            reading(ODOMETER, km, days)
            reading(HOURS, hours, days)
        }
        at.oil = plan("Oil", {meterIntervalQuantity: 100, productMeterTypeId: HOURS, lastDoneDay: day(-9), lastDoneReading: 100})
        at.paint = plan("Paint", {intervalQuantity: 1, intervalUomId: "TF_yr", lastDoneDay: day(-370)})
    }
})

feature("work of a plan by the hours asks for the hours, on its page and from Today; that of a plan by days asks for none", {
    when() {
        const before = planNow(at.oil)
        const workEffortId = take(at.oil)
        take(at.paint)
        const items = today()
        store("BOB", "ironstone.home.RepairServices.start#Repair", {workEffortId, expectedRevision: revisionOf(workEffortId)})
        const begun = today()
        const expectedRevision = revisionOf(workEffortId)
        const {asks} = inAuto("BOB", () => {
            const pages = ec.resource.script("component://mr-home/service/ironstone/home/RepairPages.js")
            return {asks: pages.repairOf({workEffortId}).forms.finish.meter.asksText}
        })
        const sent = visit("BOB", go => {
            const page = go.page(R + "RepairDetail/About", {workEffortId})
            const finish = meterValue =>
                go.post(R + "RepairDetail/finish", {
                    ...{workEffortId, outcomeEnumId: "MoutRepaired", meterValue, expectedRevision}
                }).error || ""
            return {page: has(page, "Care plan: Oil"), none: finish(""), right: finish("212")}
        })
        return {before, items, begun, asks, ...sent, after: planNow(at.oil)}
    },
    then({before, items, begun, asks, page, none, right, after}) {
        before.state == "due"
        items.find(item => item.title === "Oil").keys.includes("finish") == true
        items.find(item => item.title === "Paint").keys.includes("done") == true
        begun.find(item => item.title === "Oil").keys == "finish"
        // by its name, as the tractor has two
        asks.endsWith(": What does it read now? The last time it was 210") == true
        page == "Care plan: Oil"
        code(none) == "READING_REQUIRED"
        right == ""
        after.state == "later"
        after.lastDoneReading == 212
        after.dueReading == 312
    }
})

feature("a service that was done says which meter was read and counts for a plan, at once or from its page later", {
    when() {
        reading(HOURS, "320", 0)
        const sent = visit("BOB", go => {
            const form = go.page(R + "ServiceDone", {assetId: at.tractor})
            const save = more =>
                go.post(R + "ServiceDone/save", {
                    ...{assetId: at.tractor, by: "me", day: day(0), operationKey: more.what},
                    ...more
                }).error || ""
            return {
                meters: ["", at.oil, at.paint].map(countsForId =>
                    go.page(R + "ServiceDone/meters", {assetId: at.tractor, countsForId})
                ),
                form: has(form, "Which meter?", "Does it count for a care plan?", "Oil (by "),
                other: save({what: "First", countsForId: at.oil, meterTypeId: ODOMETER, meterValue: "1,010"}),
                right: save({what: "Second", countsForId: at.oil, meterTypeId: HOURS, meterValue: "321"})
            }
        })
        const counted = planNow(at.oil)
        // without the plan, and then from its page
        reading(HOURS, "450", 0)
        const {workEffortId} = store("BOB", "ironstone.home.RepairServices.record#ServiceDone", {
            assetId: at.tractor,
            what: "Third"
        })
        const later = visit("BOB", go => ({
            page: has(go.page(R + "RepairDetail/About", {workEffortId}), "Count it for a plan"),
            form: has(go.page("HomeAndAuto/Care/CreditForm", {workEffortId}), "Oil (by ", "What did its meter read that day?"),
            none:
                go.post("HomeAndAuto/Care/CreditForm/save", {workEffortId, creditPlanId: at.oil, creditReading: ""}).error || "",
            right:
                go.post("HomeAndAuto/Care/CreditForm/save", {workEffortId, creditPlanId: at.oil, creditReading: "451"}).error ||
                "",
            now: has(go.page(R + "RepairDetail/About", {workEffortId}), "Count it for a plan", "Care plan: Oil")
        }))
        return {...sent, counted, later, after: planNow(at.oil)}
    },
    then({meters, form, other, right, counted, later, after}) {
        form == "Which meter?,Does it count for a care plan?,Oil (by "
        // that of the plan alone, where it goes by one
        meters.map(text =>
            JSON.parse(text)
                .map(row => row.value)
                .join()
        ) == [ODOMETER + "," + HOURS, HOURS, ODOMETER + "," + HOURS]
        code(other) == "READING_REQUIRED"
        right == ""
        counted.lastDoneReading == 321
        later.page == "Count it for a plan"
        later.form == "Oil (by ,What did its meter read that day?"
        code(later.none) == "READING_REQUIRED"
        later.right == ""
        later.now == "Care plan: Oil"
        after.lastDoneReading == 451
    }
})
