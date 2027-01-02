// The repairs of a person's day (plan/design-home-auto.md §1.3, §8.5; RepairTodayServices.xml): what of Home & Auto is on Today, what each button there does, and how many count on its badge.
// Who sees a repair is Mantle's work/HouseholdRepairs.js, and each press goes to the service of the repair's page (RepairServices.xml), with the revision that the day was read with.
//
// On it are the repairs and the care that the person was given, but for a repair that is planned for a later day, and what nobody has that somebody should take now, for who may take it: what was
// reported as Now, and the care that is due or soon is. What is for no day, or waits for something, is there and does not count. Nobody is told here of what somebody else has.
//
// Care is there from the day on which its plan tells of it, whether the job of Mantle has made its work yet or not: that runs once a day, and is paused where nobody turned it on. Who takes care that has no work
// yet makes it with that press. A plan that cannot be worked out as its meter was not read asks for the reading.
//
// The papers of vehicles that end soon are on it too, for who hears of each (VehiclePapers.js todayOf): what that says is asked apart, so that neither keeps the other off the day.
//
// Done of a repair asks how it went, and of a thing with a meter what it reads: that is asked on its page, which the button opens. Care is done by the press. CC0 plus patent grant.
const lib = ec.resource.script("component://mr-mantle/service/mantle/ledger/EntityLib.js")
const access = ec.resource.script("component://mr-mantle/service/mantle/Access.js")
const households = ec.resource.script("component://mr-mantle/service/mantle/party/Households.js")
const zones = ec.resource.script("component://mr-mantle/service/mantle/party/TimeZones.js")
const repairs = ec.resource.script("component://mr-mantle/service/mantle/work/HouseholdRepairs.js")
const acts = ec.resource.script("component://mr-home/service/ironstone/home/Repairs.js")
const words = ec.resource.script("component://mr-home/service/ironstone/home/RepairPages.js")
const {text, yes} = ec.resource.script("component://framework/service/org/moqui/ScriptLib.js")
const {page} = ec.resource.script("component://mr-mantle/service/mantle/record/RecordRoutes.js")
// A part that fails does so in a transaction and an error frame of its own, so that the rest of the day is there
const calls = ec.resource.script("component://framework/service/org/moqui/admin/AdminCalls.js")
const Chores = () => ec.resource.script("component://mr-home/service/ironstone/home/Chores.js")
const L = key => ec.l10n.localize(key)
const says = (key, values) => ec.resource.expand(key, "", values)
const care = () => ec.resource.script("component://mr-home/service/ironstone/home/CarePages.js")
const {WORK, REQUEST} = repairs
const SCHEDULE = "mantle.work.maintenance.MaintenanceSchedule"
const [ANYONE, OPEN] = ["anyone", "open"]

// The household in use and its day; null for a guest and with none, who have no repairs of it
function dayHere() {
    if (!households.inside(households.mode() || {})) return null
    const here = access.household()
    const zone = zones.organizationZone(here)
    const today = zones.dayIn(ec.user.nowTimestamp, zone)
    return {here, zone, today, before: zones.dayStart(lib.addDays(today, 1), zone)}
}
// Where a row of work stands on the day of who has it: {group, isLate, isDue (it counts)}, or null for what comes later. The day that somebody chose is a plan, and only a due day that passed is late.
// Care that they have is there with its day from when its plan tells of it, and counts, as who takes it some days before means to do it; not where somebody chose another day for it
function standing({statusId, priority, estimatedStartDate, estimatedCompletionDate, careDueDate}, {zone, today}) {
    const [planned, due, told] = [estimatedStartDate, estimatedCompletionDate, careDueDate].map(at =>
        at == null ? null : zones.dayIn(at, zone)
    )
    const isLate = !!due && due < today
    if (planned && planned > today && !isLate && due !== today && told !== planned) return null
    const hasDay = !!planned || !!due || repairs.urgencyOf(priority) === "now"
    const isDue = hasDay && statusId !== "WeOnHold"
    const isEarlier = isLate || (due !== today && !!planned && planned < today)
    return {planned, due, isLate, isDue, group: !isDue ? OPEN : isEarlier ? "earlier" : "today"}
}

// ===== what is on the day =====
function items() {
    const day = dayHere()
    if (!day) return []
    const given = repairs.mine(day.here).map(row => ({row, stands: standing(row, day)}))
    const plans = plansDue(day)
    const careIds = plans.map(plan => plan.openWorkEffortId).filter(Boolean)
    const planOf = new Map(plans.map(plan => [plan.openWorkEffortId, plan]))
    const free = repairs
        .unclaimed(day.here, day.before, careIds)
        .map(row => ({row, isFree: true, plan: row.workEffortId && planOf.get(row.workEffortId)}))
    return [...given, ...free]
        .filter(({row, stands, isFree}) => !row.isPutOff && (isFree || stands))
        .flatMap(entry => itemOf(entry, day))
        .concat(careOf(plans, careIds, free, day))
        .concat(papersOf(day))
}
// The care plans that somebody is to look at now, as the list of Care has them, for who may say that care is done
function plansDue({here}) {
    if (!["MAINTENANCE_VIEW", "MAINTENANCE_EXECUTE", "MAINTENANCE_SUPERVISE"].every(id => access.hasIn(id, here))) return []
    const asked = {organizationPartyId: here, state: "due", pageNoLimit: "true"}
    const {out, failure} = calls.read("mantle.work.CarePlanServices.find#CarePlans", asked)
    if (failure) {
        ec.logger.error(`Today leaves out the care that is due in ${here}: ${failure}`)
        ec.resource.script("component://mr-home/service/ironstone/home/Today.js").leftOut(L("The care that is due"))
    }
    return Array.from(out?.planList || [])
}
// Those of them that have no work yet, each as an item for anyone, and where there are more than a day can show, how many more wait in the list. free: what unclaimed had, which has the work of the others
const MOST_CARE = 30
function careOf(plans, careIds, free, day) {
    const idle = plans.filter(plan => plan.canTake).map(plan => () => planItem(plan, day))
    const unread = unreadOf(
        plans.filter(plan => plan.needsReading && !plan.openWorkEffortId),
        day
    )
    const held = new Set(
        [...repairs.assigneesOf(careIds), ...repairs.assigneesOf(careIds, repairs.CONTRACTOR)].map(row => row.workEffortId)
    )
    const listed = new Set(free.map(({row}) => row.workEffortId))
    const left = careIds.filter(id => !held.has(id) && !listed.has(id)).length
    const all = [...idle, ...unread]
    const shown = all.slice(0, Math.max(0, MOST_CARE - free.length))
    const moreCount = left + all.length - shown.length
    return shown.map(item => item()).concat(moreCount ? moreItem(moreCount) : [])
}
const ofAnyone = fields => ({
    ...{workEffortId: null, kind: "care", group: ANYONE, isLate: false, isNow: false, forPartyIds: [], othersSee: true},
    ...{inHousehold: true, actions: [], ...fields}
})
const urlOfPlan = ({maintenanceScheduleId}) => page("page.carePlan", {maintenanceScheduleId})?.url || null
// What a row that nobody has says of its plan, the same before its work is made and after
const saidOfPlan = (plan, {zone, today}) => ({
    kind: "care",
    title: plan.name,
    whenText: care().nextText(plan, today),
    dueDate: plan.dueDay ? zones.dayStart(plan.dueDay, zone) : null,
    isLate: false,
    note: plan.thingName ?? plan.placeName ?? null
})
const planItem = (plan, day) =>
    ofAnyone({
        itemKey: SCHEDULE + ":" + plan.maintenanceScheduleId,
        url: urlOfPlan(plan),
        ...saidOfPlan(plan, day),
        actions: [{key: "take", label: L("I'll do it"), revision: plan.revision}]
    })
// One for each meter that several plans may wait for, for who may write what it reads
function unreadOf(plans, {here}) {
    if (!plans.length || !access.hasIn("MAINTENANCE_RESOURCE_EDIT", here)) return []
    const byMeter = new Map()
    for (const plan of plans) {
        const key = [plan.assetId, plan.productMeterTypeId].join("|")
        byMeter.set(key, (byMeter.get(key) || []).concat(plan))
    }
    return Array.from(byMeter, ([key, [plan, ...others]]) => () => {
        const url = urlOfPlan(plan)
        return ofAnyone({
            itemKey: "mantle.product.maintenance.AssetMeterSetting:" + key,
            title: says("Read the meter of ${thing}", {thing: plan.thingName}),
            url,
            whenText: care().needsText(plan.needsReading),
            note: words.joined([plan.meterText, ...[plan, ...others].map(({name}) => name)]),
            actions: url
                ? [
                      {
                          key: "reading",
                          label: L("Add reading"),
                          isButton: true,
                          url: care().asking(url, care().READING, plan.revision)
                      }
                  ]
                : []
        })
    })
}
function moreItem(count) {
    const url = page("page.care", {})?.url || null
    return ofAnyone({
        itemKey: SCHEDULE + ":more",
        title: count === 1 ? L("1 more care plan is due") : says("${count} more care plans are due", {count}),
        url: url && `${url}${url.includes("?") ? "&" : "?"}show=due`
    })
}
function papersOf({here}) {
    try {
        return ec.resource.script("component://mr-home/service/ironstone/home/VehiclePapers.js").todayOf(here)
    } catch (error) {
        ec.logger.error(`Today leaves out the papers of ${here}: ${error?.message ?? error}`)
        return []
    }
}
// One that cannot be read says which it is in the log, and the others are as they are: what the person was given is there by its name alone, and what nobody has is left out, as nothing says that they may see it
function itemOf({row, stands, isFree, plan}, day) {
    const ids = row.workEffortId ? {workEffortId: row.workEffortId} : {requestId: row.requestId}
    try {
        const repair = repairs.read(ids)
        const can = acts.may(repair)
        if (isFree && !(can.isFree && can.take)) return []
        return [{...described(ids, repair, can, stands, day), ...(plan ? saidOfPlan(plan, day) : {})}]
    } catch (error) {
        // what is not theirs to see is not named
        if (lib.reasonCode(error)) return []
        const how = isFree ? "leaves out the repair that nobody has" : "has by its name alone the repair"
        ec.logger.error(`Today ${how} ${ids.workEffortId || ids.requestId}: ${error?.message ?? error}`)
        return isFree ? [] : [{...keyed(ids), title: row.workEffortName, url: urlOf(ids), group: stands.group}]
    }
}
const keyed = ({workEffortId, requestId}) => ({
    itemKey: workEffortId ? WORK + ":" + workEffortId : REQUEST + ":" + requestId,
    workEffortId: workEffortId || null,
    kind: "repair"
})
const urlOf = ids => page("page.repair", ids)?.url || null
function described(ids, repair, can, stands, day) {
    const {request, work, order, assignees} = repair
    const names = lib.partyNames([...assignees, ...acts.contactsOf(repair)].map(row => row.partyId))
    const me = ec.user.userAccount?.partyId
    const others = assignees.filter(row => row.partyId !== me)
    const isNow = repairs.urgencyOf(work?.priority ?? request?.priority) === "now" && can.state !== "waiting"
    return {
        ...keyed(ids),
        title: titleOf(repair),
        url: urlOf(ids),
        whenText: whenOf(stands || (work && standing(work, day)), isNow, day),
        dueDate: work?.estimatedCompletionDate || null,
        startDate: work?.estimatedStartDate || null,
        isNow,
        group: stands ? stands.group : ANYONE,
        isLate: !!stands?.isLate,
        state: can.state,
        stateText:
            can.state === "waiting" ? L(words.WAITS_FOR[order.holdReasonEnumId] || "Waits for something") : L("Working on it"),
        assignees: others.map(({partyId}) => ({partyId, name: names[partyId]})),
        forPartyIds: assignees.map(row => row.partyId),
        note: words.joined([aboutOf(repair), ...acts.contactsOf(repair).map(({partyId}) => names[partyId])]) || null,
        othersSee: true,
        inHousehold: true,
        actions: actionsOf(ids, repair, can)
    }
}
const titleOf = ({request, work}) => work?.workEffortName || request?.requestName || L("Something is broken")
function aboutOf(repair) {
    const about = repairs.aboutOf(repair)
    if (!about) return null
    return about.entity === repairs.ASSET
        ? lib.one(repairs.ASSET, {assetId: about.id})?.assetName
        : lib.one(repairs.FACILITY, {facilityId: about.id})?.facilityName
}
// What cannot wait is Now, whenever it was planned for; else the day that it is due, or was planned for. What nobody has is of a plan then, and its day is there as if it were theirs
function whenOf(at, isNow, {today}) {
    if (isNow) return L("Now##Repair")
    if (!at) return null
    if (at.due && at.due <= today) return at.isLate ? Chores().dueText({dueDate: at.due, isLate: true}, today) : L("Due today")
    if (!at.planned) return null
    return at.planned === today ? L("Planned for today") : says("Planned for ${day}", {day: Chores().dayText(at.planned, today)})
}
// What comes next first, each with the revision that it was read with
function actionsOf(ids, repair, can) {
    const revision = repairs.revisionOf(repair)
    if (can.isFree && can.take && !repair.isGiven) return [{key: "take", label: L("I'll do it"), revision}]
    if (!repair.isGiven) return []
    const done = asksMore(repair)
        ? {key: "finish", label: L("Done"), isButton: true, url: words.asking(urlOf(ids), "finish", revision)}
        : {key: "done", label: L("Done"), revision}
    return [
        can.goOn && {key: "goOn", label: L("Go on"), isButton: true, revision},
        can.start && {key: "start", label: L("Start"), isButton: true, revision},
        can.finish && can.state !== "waiting" && done
    ].filter(Boolean)
}
// Whether the page has more to ask than that it is done: how a repair went, what a meter reads, and whether a thing that did not work does now
function asksMore(repair) {
    const {here, order} = repair
    if (!words.careOf(repair, "toDo")) return true
    const assetId = order?.assetId
    if (!assetId) return false
    const meter = acts.meterOf(assetId, order)
    // a plan that goes by days alone needs no reading
    const isAsked = order.maintenanceScheduleId ? !!meter?.isNeeded : !!meter
    return isAsked || repairs.brokenSince([assetId], here).has(assetId)
}

// ===== what is done with it =====
const missing = () => lib.denied("ITEM_UNAVAILABLE", L("This is not available any more"))
const ACTS = {
    take: {service: "take#Repair", given: {who: "me"}, told: "You do ${title}"},
    start: {service: "start#Repair", told: "Working on it: ${title}"},
    goOn: {service: "continue#Repair", told: "Working on it: ${title}"},
    done: {service: "finish#Repair", told: "Done: ${title}"}
}
// act#TodayItem: nothing of it is taken back here, as its page has what one can do with it then
function act({itemKey, actionKey, undo, expectedRevision}) {
    const [entity, id] = text(itemKey).split(/:(.*)/s)
    if (entity === SCHEDULE) return actOnPlan(id, {actionKey, undo, expectedRevision})
    const press = Object.hasOwn(ACTS, text(actionKey)) ? ACTS[text(actionKey)] : null
    if (!id || ![WORK, REQUEST].includes(entity) || !press || yes(undo) || !dayHere()) missing()
    const ids = entity === WORK ? {workEffortId: id} : {requestId: id}
    const repair = repairs.read(ids)
    const title = titleOf(repair)
    // how a repair went is not said for them
    if (actionKey === "done" && acts.may(repair).isOpen && asksMore(repair))
        lib.denied("OUTCOME_REQUIRED", L("Say on its page how it went"))
    const given = {...ids, ...press.given, organizationPartyId: repair.here, expectedRevision}
    const out = lib.call(
        "ironstone.home.RepairServices." + press.service,
        actionKey === "done" ? {...given, outcomeEnumId: "MoutRepaired"} : given
    )
    if (ec.message.hasError()) return {}
    return {message: out.isChanged === false ? out.message : says(press.told, {title}), subject: title, canUndo: false}
}

// Care that has no work yet is taken, and nothing else is done with it here
function actOnPlan(maintenanceScheduleId, {actionKey, undo, expectedRevision}) {
    const day = dayHere()
    if (!maintenanceScheduleId || text(actionKey) !== "take" || yes(undo) || !day) missing()
    const asked = {organizationPartyId: day.here, maintenanceScheduleId}
    const out = lib.call("ironstone.home.RepairServices.take#Care", {...asked, expectedRevision})
    if (ec.message.hasError()) return {}
    const title = lib.one(SCHEDULE, {maintenanceScheduleId})?.scheduleName || ""
    return {message: out.isChanged === false ? out.message : says(ACTS.take.told, {title}), subject: title, canUndo: false}
}

// ===== the badge, and the + menu =====
// count#TodayItems: of what items() has as the person's own, that which is for today or from earlier
function counts() {
    const day = dayHere()
    const due = !day
        ? []
        : repairs
              .mine(day.here)
              .filter(row => !row.isPutOff)
              .map(row => standing(row, day))
              .filter(stands => stands?.isDue)
              // a paper counts once its last day has come
              .concat(papersOf(day).filter(item => ["today", "earlier"].includes(item.group)))
    return {today: due.length, late: due.filter(({isLate}) => isLate).length}
}
// Who reports a problem, as the buttons on the pages have it
const mayReport = () => !!dayHere() && access.hasIn("MAINTENANCE_REQUEST", access.household())

;({items, act, counts, mayReport})
