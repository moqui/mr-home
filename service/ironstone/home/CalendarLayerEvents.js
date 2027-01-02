// What Chores and Home & Auto show in a calendar (plan/design-home-auto.md §1.3; CalendarLayerServices.xml), on its page and on a phone. Which households are asked, and who has the layer at all, is
// Mantle's CalendarLayers.js answer(). What the person sees in one is said by the files that the app's own pages read, asked here again for each household.
//
// Each event is a day and a name. A day is the one of the household, wherever the person is, and nothing is worked out from now, so a phone reads an event again only when its name or its day changed. Care
// that its meter was read to have reached moves once by itself: from the day of that reading to the day that its work is made for. An id stays as long as there is something to do: of a chore that of this
// time of it, and of a care plan its own, before and after its work is made. CC0 plus patent grant.
const {addDays} = ec.resource.script("component://mr-mantle/service/mantle/ledger/EntityLib.js")
const {answer} = ec.resource.script("component://mr-mantle/service/mantle/work/CalendarLayers.js")
const households = ec.resource.script("component://mr-mantle/service/mantle/party/Households.js")
const chores = ec.resource.script("component://mr-mantle/service/mantle/work/ChoreFinds.js")
const repairs = () => ec.resource.script("component://mr-mantle/service/mantle/work/HouseholdRepairs.js")
const care = () => ec.resource.script("component://mr-mantle/service/mantle/work/CarePlans.js")
const acts = () => ec.resource.script("component://mr-home/service/ironstone/home/Repairs.js")
const papers = () => ec.resource.script("component://mr-mantle/service/mantle/product/BelongingPapers.js")
const [WORK, CARE_PLAN, PAPER] = [
    "mantle.work.effort.WorkEffort",
    "mantle.work.maintenance.MaintenanceSchedule",
    "mantle.product.maintenance.AssetRegistration"
]

// A whole day, whose end is the day after it. recordEntityName and recordId: what the calendar's page links to, where the person may open it
const onDay = (uid, summary, day, recordEntityName, recordId) => ({
    ...{uid, summary, allDay: true, startDate: day, endDate: addDays(day, 1)},
    ...{recordEntityName, recordId}
})
const choreDays = p =>
    answer("Chores", p, {
        ofHousehold: (here, window) =>
            chores
                .dueDays(window)
                .map(({workEffortId, name, day}) => onDay("chore-" + workEffortId, name, day, WORK, workEffortId))
    })
const houseAndCarDays = p => answer("HomeAndAuto", p, {ofHousehold: houseAndCar})
function houseAndCar(here, {fromDay, thruDay}) {
    // a guest has nothing of Home & Auto, whatever is turned on for them
    if (!households.inside(households.mode() || {})) return []
    const works = repairs().dated(here)
    // the first open work of each plan, which has the plan's id: another one, if there is one, is a repair like any other
    const firsts = new Map(works.toReversed().map(row => [row.maintenanceScheduleId, row.workEffortId]))
    const plans = care().dueDays(here, firsts)
    // what a contact comes for on its day is in the calendar with that visit, so it is not there twice, as on its page
    const comes = acts().visitDays(
        works.map(row => row.workEffortId),
        here
    )
    const ends = papers().endDays(here, {fromDay, thruDay})
    // cut by the day before an event is made of it, as a plan may be due in a year that has no date
    const isIn = ({day}) => day >= fromDay && day <= thruDay
    // care says what it is for, as several cars have their oil changed
    const careText = (name, thingName) => Array.from(new Set([name, thingName].filter(Boolean))).join(" · ")
    const ofWork = ({workEffortId, name, day, maintenanceScheduleId, thingName}) => {
        const isOfPlan = maintenanceScheduleId && firsts.get(maintenanceScheduleId) === workEffortId
        const uid = isOfPlan ? "care-" + maintenanceScheduleId : "repair-" + workEffortId
        return onDay(uid, careText(name, thingName) || ec.l10n.localize("Something is broken"), day, WORK, workEffortId)
    }
    const ofPlan = ({maintenanceScheduleId, name, thingName, day}) =>
        onDay("care-" + maintenanceScheduleId, careText(name, thingName), day, CARE_PLAN, maintenanceScheduleId)
    const ofPaper = ({assetId, assetRegSeqId, name, assetName, day}) => {
        const summary = ec.resource.expand("${paper} of ${vehicle} ends", "", {paper: name, vehicle: assetName})
        return onDay(["paper", assetId, assetRegSeqId].join("-"), summary, day, PAPER, [assetId, assetRegSeqId].join("|"))
    }
    const events = [
        ...works.filter(row => isIn(row) && comes.get(row.workEffortId) !== row.day).map(ofWork),
        ...plans.planList.filter(isIn).map(ofPlan),
        ...ends.filter(isIn).map(ofPaper)
    ]
    return {events, isPart: plans.isPart}
}

;({choreDays, houseAndCarDays})
