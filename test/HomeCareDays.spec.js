// Care that gets another day, and the visit of a contact for it (plan/design-home-auto.md §8.2, §8.5; service/HomeCare.secas.xml, ironstone/home/Repairs.js): what is late or due today can be given a later day, to somebody
// and to a contact, and the visit ends with the work, whichever page ends that. Run: ./moq test mr-home --spec HomeCareDays
const kit = ec.resource.script("component://mr-home/test/HomeSpecLib.js").lib({prefix: "HQG", call, login, signedInAgo})
const {id, rows} = kit
const {presses, calls, visits, dayFromNow, setUp, at} = ec.resource
    .script("component://mr-home/test/HomeRepairFixture.js")
    .repairing(kit)
const {inAuto, store} = ec.resource.script("component://mr-home/test/HomeBelongingFixture.js").belongings(kit)
const C = "mantle.work.CarePlanServices."
const YEAR = {intervalQuantity: 1, intervalUomId: "TF_yr"}
const plan = (name, more) => store("BOB", C + "store#CarePlan", {name, assetId: at.oven, ...YEAR, ...more}).maintenanceScheduleId
const planNow = maintenanceScheduleId => store("BOB", C + "get#CarePlan", {maintenanceScheduleId}).plan
const pressPlan = (verb, maintenanceScheduleId, more = {}) =>
    store("BOB", C + verb, {maintenanceScheduleId, expectedRevision: planNow(maintenanceScheduleId).revision, ...more})
const withWork = (name, more) => {
    const planId = plan(name, more)
    return {planId, workEffortId: pressPlan("make#CareWork", planId).workEffortId}
}
const dayOf = at => ec.resource.script("component://mr-mantle/service/mantle/party/TimeZones.js").dayIn(at, zone())
const zone = () => ec.resource.script("component://mr-mantle/service/mantle/party/TimeZones.js").organizationZone(id("JONES"))
const windowOf = ({workEffortId}) => {
    const row = rows("mantle.work.effort.WorkEffort", {workEffortId})[0]
    return [row.estimatedStartDate, row.estimatedCompletionDate].map(at => (at == null ? "none" : dayOf(at))).join()
}
// due 9 days ago, today and in 5 days
const TIMES = {late: {lastDoneDay: -374}, today: {firstDueDay: 0}, soon: {firstDueDay: 5, leadDays: 9}}
const timed = name =>
    Object.fromEntries(Object.entries(TIMES[name]).map(([key, days]) => [key, key === "leadDays" ? days : dayFromNow(days)]))

spec({setupSpec: setUp})

feature(
    "care that is late, due today or soon gets a later day, with somebody and with a contact, also its own due day; its plan is due as before",
    {
        when() {
            const days = Object.keys(TIMES).map(name => {
                const [given, called] = ["given ", "called "].map(how => withWork(how + name, timed(name)))
                const due = planNow(given.planId).dueDay
                const own = planNow(called.planId).dueDay
                const to = dayFromNow(name === "soon" ? 5 : 3)
                const outs = [
                    presses(
                        "BOB",
                        "take#Repair",
                        {workEffortId: given.workEffortId},
                        {who: "person", partyId: id("CAROL"), day: to}
                    ),
                    calls({workEffortId: called.workEffortId}, {day: to, inCalendar: "Y"})
                ]
                return {
                    errors: outs.map(out => out.error || "").join(""),
                    windows: [given, called].map(each => windowOf(each) === to + "," + to).join(),
                    isDueAsBefore: planNow(given.planId).dueDay === due && planNow(called.planId).dueDay === own
                }
            })
            // the contact whose day it was does not come: it is due again when its plan says
            const gone = withWork("gone", timed("late"))
            const before = windowOf(gone).split(",")[1]
            const ids = {workEffortId: gone.workEffortId}
            calls(ids, {day: dayFromNow(3), inCalendar: "Y"})
            presses("BOB", "remove#Contractor", ids, {contractorPartyId: id("PLUMBER")})
            return {days, gone: windowOf(gone) === "none," + before}
        },
        then({days, gone}) {
            days.map(each => each.errors).join("") == ""
            days.map(each => each.windows) == ["true,true", "true,true", "true,true"]
            days.every(each => each.isDueAsBefore) == true
            gone == true
        }
    }
)

feature(
    "the visit of a contact ends with the work of its plan, done, skipped or counted on the page of the plan; a plan that ends leaves the work that a contact has",
    {
        when() {
            const visited = name => {
                const made = withWork(name, timed("today"))
                calls({workEffortId: made.workEffortId}, {day: dayFromNow(2), inCalendar: "Y"})
                return made
            }
            const stateOf = ({workEffortId}) => visits(workEffortId).split(" ").pop()
            const [done, skipped, counted, paused, ended] = ["done", "skipped", "counted", "paused", "ended"].map(visited)
            const before = [done, skipped, counted, paused, ended].map(stateOf).join()
            const outs = [
                pressPlan("complete#CarePlan", done.planId),
                pressPlan("skip#CarePlan", skipped.planId, {reason: "Not this year"}),
                store("BOB", "ironstone.home.RepairServices.record#ServiceDone", {
                    ...{assetId: at.oven, what: "Service", day: dayFromNow(0), maintenanceScheduleId: counted.planId}
                }),
                pressPlan("pause#CarePlan", paused.planId),
                pressPlan("end#CarePlan", ended.planId)
            ]
            return {
                before,
                errors: outs.map(out => out.error || "").join(""),
                after: [done, skipped, counted, paused, ended].map(stateOf).join()
            }
        },
        then({before, errors, after}) {
            before == "on,on,on,on,on"
            errors == ""
            after == "off,off,off,on,on"
        }
    }
)
