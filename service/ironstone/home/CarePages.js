// The pages of care plans as they read (plan/design-home-auto.md §8.4, §8.5 CarePlansFind and CarePlanDetail): what a thing or a place needs again and again, by days, by what its meter counts, or by
// both. Who sees and who changes a plan is said by Mantle's mantle.work.CarePlanServices at every call again; nothing here decides it. CC0 plus patent grant.
const lib = ec.resource.script("component://mr-mantle/service/mantle/ledger/EntityLib.js")
const {text, textOrNull} = ec.resource.script("component://framework/service/org/moqui/ScriptLib.js")
const pages = ec.resource.script("component://mr-home/service/ironstone/home/PlacePages.js")
const {says, call, list, part, ofPage, todayHere, capabilities} = pages
const {L, amountText, numberText, revisionFor, NEW, CHANGE, idsFor} = ec.resource.script(
    "component://mr-home/service/ironstone/home/VehicleWords.js"
)
const {typed} = ec.resource.script("component://mr-home/service/ironstone/home/TypedNumbers.js")
const households = ec.resource.script("component://mr-mantle/service/mantle/party/Households.js")
const Chores = () => ec.resource.script("component://mr-home/service/ironstone/home/Chores.js")
const belongings = () => ec.resource.script("component://mr-home/service/ironstone/home/BelongingPages.js")
const vehicles = () => ec.resource.script("component://mr-home/service/ironstone/home/VehiclePages.js")
const CARE = "mantle.work.CarePlanServices."
const SCHEDULE = "mantle.work.maintenance.MaintenanceSchedule"
const here = () => ec.context.get("householdPartyId")
const tell = (said, type = "success") => ec.message.addMessage(said, type)
const may = permission => capabilities().includes(permission)
const sees = () => may("MAINTENANCE_VIEW")
const mayPlan = () => sees() && (may("MAINTENANCE_PLAN") || may("MAINTENANCE_SUPERVISE"))
const joined = parts => parts.filter(Boolean).join(" · ")
// Whether the household has a plan, for the menu; or this thing or place
const hasAny = (target = {}) =>
    sees() &&
    lib
        .find(SCHEDULE, {organizationPartyId: here(), ...target})
        .useCache(false)
        .limit(1)
        .count() > 0

// ===== words =====
const STATES = {
    late: ["Late##Care", "negative"],
    due: ["Due##Care", "warning"],
    soon: ["Soon##Care", "info"],
    needsReading: ["Needs a reading", "warning"],
    later: ["Later##Care", "grey-7"],
    noMeter: ["No meter to go by", "warning"],
    unknown: ["Not known when", "warning"],
    paused: ["Paused##Care", "grey-7"],
    gone: ["Not in use any more", "grey-7"],
    draft: ["Not in use yet", "grey-7"],
    ended: ["Ended##Care", "grey-7"]
}
const TIME = {
    TF_day: ["Every day", "Every ${count} days"],
    TF_wk: ["Every week", "Every ${count} weeks"],
    TF_mon: ["Every month", "Every ${count} months"],
    TF_yr: ["Every year", "Every ${count} years"]
}
const EITHER = {
    TF_day: ["Every day or ${amount}, whichever is first", "Every ${count} days or ${amount}, whichever is first"],
    TF_wk: ["Every week or ${amount}, whichever is first", "Every ${count} weeks or ${amount}, whichever is first"],
    TF_mon: ["Every month or ${amount}, whichever is first", "Every ${count} months or ${amount}, whichever is first"],
    TF_yr: ["Every year or ${amount}, whichever is first", "Every ${count} years or ${amount}, whichever is first"]
}
// The rule in one sentence
function ruleText({intervalQuantity, intervalUomId, meterIntervalQuantity, meterUomId}) {
    const amount = meterIntervalQuantity == null ? null : amountText(meterIntervalQuantity, meterUomId)
    const count = intervalQuantity == null ? null : Number(intervalQuantity)
    const words = (amount ? EITHER : TIME)[intervalUomId]
    if (count && words) return says(words[count === 1 ? 0 : 1], {count, amount})
    return amount ? says("Every ${amount}##Care", {amount}) : ""
}
const needsText = needsReading => L(needsReading === "reading" ? "We need a first reading" : "We need a newer reading")
// When it is due next, or since when it is. By a meter it is due since the meter read so much, and never late
function nextText({state, dueDay, dueReading, meterUomId, cameFirst, needsReading}, today) {
    if (["ended", "draft", "gone", "paused", "unknown"].includes(state)) return ""
    if (state === "noMeter") return L("Say what it counts in, or change the plan")
    const day = dueDay && Chores().dueText({dueDate: dueDay, isLate: dueDay < today, isDue: dueDay === today}, today)
    if (needsReading)
        return joined([needsText(needsReading), day && (dueDay <= today ? day : says("${day} at the latest", {day}))])
    const reading = dueReading == null ? null : amountText(dueReading, meterUomId)
    const came = which => [which, "both"].includes(cameFirst)
    if (cameFirst) return joined([came("day") && day, came("reading") && says("Its meter has reached ${reading}", {reading})])
    if (day && reading) return says("${day} or at ${reading}", {day, reading})
    return day || (reading ? says("At ${reading}", {reading}) : "")
}
const dayText = (day, today) => (day ? Chores().pastText(day, today) : "")
function lastText({lastDoneDay, lastDoneReading, lastSkippedDay, meterUomId}, today) {
    const done = lastDoneDay ? joined([dayText(lastDoneDay, today), amountText(lastDoneReading, meterUomId)]) : ""
    return lastSkippedDay && lastSkippedDay > (lastDoneDay || "")
        ? joined([L("Skipped##Care"), dayText(lastSkippedDay, today), done])
        : done
}
const WORK_STATES = {toDo: "To do", working: "Working on it", waiting: "It waits for something"}
// A plan with its words, for a list and for its page
function rowOf(plan, today) {
    const [stateText, stateColor] = STATES[plan.state] || STATES.unknown
    return {
        ...{carePlanId: plan.maintenanceScheduleId, planName: plan.name, assetId: plan.assetId, facilityId: plan.facilityId},
        ...{state: plan.state, revision: plan.revision, openWorkEffortId: plan.openWorkEffortId, needsReading: plan.needsReading},
        aboutText: plan.thingName ?? plan.placeName ?? "",
        ruleText: ruleText(plan),
        nextText: nextText(plan, today),
        lastText: lastText(plan, today) || "",
        ...{stateText: L(stateText), stateColor},
        workText: plan.openWorkState ? L(WORK_STATES[plan.openWorkState]) : null
    }
}

// ===== the list =====
const SHOWN = ["open", "due", "ended", "all"]
const found = asked => part(CARE + "find#CarePlans", ofPage(asked))
function find({words, show, assetId, facilityId, pageIndex, pageSize}) {
    const state = SHOWN.includes(show) ? show : "open"
    const {out, failure} = found({
        ...{state, text: textOrNull(words), assetId: textOrNull(assetId), facilityId: textOrNull(facilityId)},
        ...{pageIndex, pageSize, pageNoLimit: ec.context.get("pageNoLimit")}
    })
    const today = todayHere()
    return {
        failure,
        state,
        ...Object.fromEntries(Object.entries(out || {}).filter(([name]) => /^planList(Page|Count)/.test(name))),
        planList: list(out?.planList).map(row => rowOf(row, today)),
        mayPlan: out?.mayPlan === true,
        isFiltered: [words, assetId, facilityId].some(value => text(value)) || state !== "open",
        cutText: out?.isCut ? L("There are more plans than are looked through here.") : null,
        filterText: joined([
            text(assetId) ? belongings().chosen("thing", assetId)[0]?.text : null,
            text(facilityId) ? belongings().chosen("place", facilityId)[0]?.text : null
        ])
    }
}
// Those of a thing or a place, for its page; null for who sees none
function openOf({assetId, facilityId}) {
    if (!sees()) return null
    const {out, failure} = found({...{assetId, facilityId}, pageSize: 50})
    const today = todayHere()
    const rows = list(out?.planList).map(row => rowOf(row, today))
    return {
        failure,
        mayPlan: out?.mayPlan === true,
        planList: rows,
        moreCount: Math.max(0, (out?.planListCount || 0) - rows.length)
    }
}
// The part of the start page: what somebody is to look at, and for who plans, where there is no plan, how to begin
function atHome() {
    if (!sees()) return {isShown: false}
    const isFirst = !hasAny()
    const {out, failure} = isFirst ? {} : found({state: "due", pageSize: 5})
    const today = todayHere()
    const planList = list(out?.planList).map(row => rowOf(row, today))
    return {
        failure,
        planList,
        moreCount: Math.max(0, (out?.planListCount || 0) - planList.length),
        mayBegin: isFirst && mayPlan(),
        isShown: !!failure || planList.length > 0 || (isFirst && mayPlan())
    }
}
// What comes next of each thing, for the cards of the vehicles: {assetId, day, isOver, words}; what is to be looked at now goes before what comes, and one without a day is there from when it is due
function ahead(today) {
    if (!hasAny()) return []
    return list(found({pageNoLimit: "true"}).out?.planList)
        .filter(row => row.assetId && ["late", "due", "soon", "needsReading", "later"].includes(row.state))
        .map(row => ({
            assetId: row.assetId,
            day: row.dueDay || row.reachedDay || row.estimatedDay || (row.state === "later" ? "9999" : today),
            isOver: ["late", "due"].includes(row.state),
            words: row.name + ": " + nextText(row, today)
        }))
}
// What is due of one thing, for the page of a vehicle
function dueOf(assetId, today) {
    if (!sees()) return []
    return list(found({assetId, state: "due", pageNoLimit: "true"}).out?.planList).map(row => ({
        ...{carePlanId: row.maintenanceScheduleId, whatText: row.name, whenText: nextText(row, today)},
        ...{day: row.dueDay || row.reachedDay || today, isLate: row.state === "late"}
    }))
}

// ===== one plan =====
const DETAIL = "/apps/HomeAndAuto/Care/CarePlanDetail"
const DIALOGS = {done: "CareDoneDialog", skip: "CareSkipDialog"}
const READING = "CareReadingDialog"
// An address of the page that opens a dialog, for what a page or a day read at this revision
const asking = (url, dialog, revision) =>
    url && `${url}${url.includes("?") ? "&" : "?"}asOf=${encodeURIComponent(revision)}&_openDialog=${dialog}`
// Whether it is as it was read: work that the job made since, and that nobody has, changes nothing
const isAsRead = (plan, revision) => [plan.revision, plan.revisionBefore].includes(text(revision) || "-")
// Those who have its work but for who asks, and how the page says so, as that of a repair does
const isOther = partyId => partyId !== ec.user.userAccount?.partyId
const othersOn = plan => list(plan.openWorkPartyIds).filter(isOther)
const heldText = plan => says("It is with ${names} now.", {names: list(plan.openWorkNames).filter(Boolean).join(", ")})
function holderOf(plan) {
    if (!plan.openWorkEffortId) return null
    if (othersOn(plan).length) return heldText(plan)
    return L(list(plan.openWorkPartyIds).length ? "It is yours now" : "Nobody has it yet")
}
// What Done asks first where somebody else has the work: who does it then takes it over from them
function takenOver(plan) {
    const others = othersOn(plan)
    if (!others.length) return null
    const contacts = list(plan.openWorkContractorIds)
    return [
        heldText(plan),
        others.some(partyId => !contacts.includes(partyId)) ? L("Who had it is told.") : null,
        contacts.length ? L("The contact is not told: call them.") : null
    ]
        .filter(Boolean)
        .join(" ")
}
// Where the plan is another by now, the page opens without the dialog and says so. The dialog is there for its button, with another id
function dialogsOf(plan, {asOf, asked}) {
    const verb = Object.keys(DIALOGS).find(name => DIALOGS[name] === asked)
    const isTurned = !!verb && !!text(asOf) && !isAsRead(plan, asOf)
    return {
        turnedText: !isTurned
            ? null
            : othersOn(plan).length
              ? heldText(plan)
              : L("Somebody changed this plan, or did or skipped it, since you read it. This is how it is now."),
        dialogIds: {...DIALOGS, ...(isTurned ? {[verb]: DIALOGS[verb] + "Now"} : {})}
    }
}
function planOf({carePlanId, asOf, asked}) {
    const {out, failure} = part(CARE + "get#CarePlan", ofPage({maintenanceScheduleId: textOrNull(carePlanId)}))
    if (!out?.plan) return {failure: failure || L("That is not available")}
    const {plan} = out
    const today = todayHere()
    const row = rowOf(plan, today)
    const mayRead = !!plan.productMeterTypeId && !plan.isGone && may("MAINTENANCE_RESOURCE_EDIT")
    const primary =
        plan.needsReading && mayRead
            ? "reading"
            : plan.canTake
              ? "take"
              : plan.canComplete
                ? "done"
                : plan.canResume
                  ? "resume"
                  : null
    const at = (name, can) => (!can ? null : name === primary ? "main" : "beside")
    return {
        plan,
        ...row,
        ...dialogsOf(plan, {asOf, asked}),
        about: {
            ...{assetId: plan.assetId, facilityId: plan.facilityId, name: row.aboutText},
            opens: may("MAINTENANCE_RESOURCE_VIEW")
        },
        holderText: holderOf(plan),
        lines: linesOf(plan, row, today),
        at: {
            reading: at("reading", mayRead),
            take: at("take", plan.canTake),
            done: at("done", plan.canComplete),
            resume: at("resume", plan.canResume)
        },
        hasMore: plan.canSkip || plan.canPause || plan.canEnd,
        doneForm: plan.canComplete ? doneForm(plan, today) : null,
        skipForm: plan.canSkip ? skipForm(plan, today) : null,
        endReason: out.endReason || null,
        timeList: list(out.timeList).map(time => ({
            dayText: dayText(time.day, today),
            kindText: L(time.kind === "done" ? "Done" : "Skipped##Care"),
            readingText: amountText(time.readingValue, plan.meterUomId),
            whoText: list(time.personNames).join(", "),
            reasonText: time.reason || "",
            workEffortId: time.workEffortId || null
        })),
        today
    }
}
// What is so, a line each: {nameText, valueText}
function linesOf(plan, {nextText: next, lastText: last}, today) {
    const estimated =
        !plan.cameFirst && plan.estimatedDay && plan.dueReading != null
            ? says("Its meter is there about ${day}, as it counted lately", {day: Chores().dateText(plan.estimatedDay, today)})
            : null
    return [
        ["Next##Care", joined([next, estimated])],
        ["The last time##Care", last || L("Not yet##Care")],
        [
            "The last reading",
            plan.lastReading == null
                ? null
                : joined([amountText(plan.lastReading, plan.meterUomId), dayText(plan.lastReadingDay, today)])
        ],
        // by a meter alone it has no day to be told before
        [
            "Told before",
            !plan.intervalQuantity && !plan.dueDay ? null : plan.leadDays ? daysText(plan.leadDays) : L("On the day itself")
        ]
    ]
        .filter(([, value]) => value)
        .map(([name, value]) => ({nameText: L(name), valueText: value}))
}
const daysText = count => (Number(count) === 1 ? L("1 day") : says("${count} days", {count}))

// ===== done and skipped =====
// What a form asks of the meter that the plan goes by, as the form of a reading does (VehiclePages.js readingFields)
function meterFields(plan, today) {
    const {newOptions, sideOptions, values} = vehicles().readingFields({meterList: []}, today)
    const last = joined([amountText(plan.lastReading, plan.meterUomId), dayText(plan.lastReadingDay, today)])
    return {
        newOptions,
        sideOptions,
        meterTitle: says("What does it read? (${meter})", {meter: plan.meterText || L("Meter")}),
        lastText: last ? says("The last time: ${reading}", {reading: last}) : L("It was not read yet"),
        values: {
            ...{meterValue: values.meterValue, asks: values.asks, isNewMeter: values.isNewMeter, reason: "", isBeforeReset: ""},
            ...{assetId: plan.assetId, productMeterTypeId: plan.productMeterTypeId}
        }
    }
}
const pressed = plan => ({
    carePlanId: plan.maintenanceScheduleId,
    expectedRevision: plan.revision,
    operationKey: ec.user.randomString(24)
})
function doneForm(plan, today) {
    const mine = ec.user.userAccount?.partyId
    const names = lib.partyNames(households.peopleOf(here()))
    // one whose meter is gone is done without a reading
    const hasMeter = !!plan.productMeterTypeId && plan.state !== "noMeter"
    const meter = hasMeter ? meterFields(plan, today) : null
    return {
        ...meter,
        hasMeter,
        takenOverText: takenOver(plan),
        peopleOptions: Object.entries(names)
            .map(([key, name]) => ({key, text: key === mine ? says("${name} (you)", {name}) : name}))
            .sort((a, b) => (a.key === mine ? -1 : b.key === mine ? 1 : a.text.localeCompare(b.text))),
        values: {...meter?.values, ...pressed(plan), readingDay: today, partyId: mine}
    }
}
function skipForm(plan, today) {
    const hasMeter = !!plan.needsReading
    const meter = hasMeter ? meterFields(plan, today) : null
    return {...meter, hasMeter, values: {...meter?.values, ...pressed(plan), readingDay: today, skipReason: ""}}
}
// A form that came second, as of a repair (RepairPages.js cameSecond): what is so now, and the page behind it is drawn again, which gives the form its revision
function cameSecond({message, mayAgain}) {
    const more = mayAgain
        ? "What you typed is still there. Look at it again, and send it once more if it is still right."
        : "What you typed is not saved."
    ec.message.addError([message, L(more)].join(" "))
    if (!String(ec.web?.request?.getHeader("Accept") ?? "").includes("text/html")) ec.web?.sendJsonResponse({shownOn: [DETAIL]})
}
const SERVICES = {
    done: CARE + "complete#CarePlan",
    skip: CARE + "skip#CarePlan",
    pause: CARE + "pause#CarePlan",
    resume: CARE + "resume#CarePlan",
    end: CARE + "end#CarePlan",
    take: "ironstone.home.RepairServices.take#Care"
}
const SAID = {
    done: "It is done",
    skip: "It is skipped this time",
    pause: "It is paused",
    resume: "It goes on",
    end: "The plan has ended",
    take: "It is yours now"
}
const WITH_FORM = ["done", "skip", "end"]
// A press on the page of a plan
function act(verb, sent) {
    const {carePlanId, expectedRevision, operationKey} = sent
    const given = {maintenanceScheduleId: carePlanId, expectedRevision}
    if (["done", "skip"].includes(verb)) {
        given.operationKey = textOrNull(operationKey)
        if (text(sent.meterValue) || text(sent.isNewMeter) === "Y") {
            const reading = vehicles().readingSent(sent)
            if (!reading) return {}
            Object.assign(given, {
                meterValue: reading.meterValue,
                ...{readingReason: textOrNull(reading.reason), isBeforeReset: textOrNull(reading.isBeforeReset)}
            })
        }
    }
    if (verb === "done") Object.assign(given, {day: textOrNull(sent.readingDay), partyId: textOrNull(sent.partyId)})
    if (verb === "skip") given.reason = sent.skipReason
    if (verb === "end") given.reason = textOrNull(sent.endReason)
    const out = call(SERVICES[verb], ofPage(given))
    if (ec.message.hasError()) return {}
    if (out.isChanged === false && !out.alreadyApplied) {
        if (WITH_FORM.includes(verb)) cameSecond(out)
        else tell(out.message, "info")
        return {}
    }
    tell([L(SAID[verb]), ["done", "skip", "resume"].includes(verb) ? thenText(carePlanId) : null].filter(Boolean).join(". "))
    return out
}
// When it is due after that, which is asked in the transaction that wrote it: a part of a page is read beside it
function thenText(carePlanId) {
    const {plan} = call(CARE + "get#CarePlan", ofPage({maintenanceScheduleId: carePlanId}))
    const next = plan ? nextText(plan, todayHere()) : ""
    return next ? says("The next time: ${when}", {when: next}) : null
}

// ===== the form of a plan =====
const UNITS = {TF_day: "Days", TF_wk: "Weeks", TF_mon: "Months", TF_yr: "Years"}
const numberOf = value => (value == null ? "" : numberText(value, "0.###"))
// The meters of a thing that count, for a plan to go by: {key, text}
function meterChoices(assetId) {
    const {thing} = text(assetId) ? belongings().thingOf(text(assetId)) : {}
    return list(thing?.meterList).map(meter => ({
        key: meter.productMeterTypeId,
        text: joined([meter.meterText || L("Meter"), amountText(meter.lastValue, meter.meterUomId)])
    }))
}
// The form of a plan, with what it does as it stands
function formOf(asked) {
    const form = text(asked.carePlanId) ? changeOf(asked.carePlanId) : newOf(asked)
    return form.failure ? form : {...form, values: {...form.values, dates: datesText(form.values)}}
}
// A new plan, maybe of a thing or a place
function newOf({assetId, facilityId}) {
    if (!mayPlan()) return {failure: L("You may not plan the care of this household")}
    const thingId = text(assetId)
    const meterOptions = meterChoices(thingId)
    return {
        isNew: true,
        thingOptions: belongings().chosen("thing", thingId),
        placeOptions: thingId ? [] : belongings().chosen("place", facilityId),
        isFixed: !!thingId || !!text(facilityId),
        aboutText: belongings().chosen(thingId ? "thing" : "place", thingId || facilityId)[0]?.text || null,
        // of a thing that is chosen here it is known later
        mayCount: !text(facilityId) && (!thingId || meterOptions.length > 0),
        ...{meterOptions, hasStart: true},
        ...offered(),
        values: {
            ...{carePlanId: "", formFor: NEW, expectedRevision: "", operationKey: ec.user.randomString(24)},
            ...{assetId: thingId, facilityId: thingId ? "" : text(facilityId)},
            ...{planName: "", intervalQuantity: "", intervalUomId: "TF_mon", meterIntervalQuantity: ""},
            ...{productMeterTypeId: meterOptions[0]?.key || ""},
            ...{lastDoneDay: "", lastDoneReading: "", firstDueDay: "", firstDueReading: "", leadDays: "", instructions: ""}
        }
    }
}
const offered = () => ({
    unitOptions: Object.entries(UNITS).map(([key, words]) => ({key, text: L(words)})),
    leadText: says("How many days before it is told? Empty: ${days}", {days: daysText(leadDaysHere())})
})
const leadDaysHere = () => ec.resource.script("component://mr-home/service/ironstone/home/HomeAutoSettings.js").careDaysOf(here())
function changeOf(carePlanId) {
    const {out, failure} = part(CARE + "get#CarePlan", ofPage({maintenanceScheduleId: carePlanId}))
    if (!out?.plan) return {failure: failure || L("That is not available")}
    const {plan} = out
    if (!plan.canChange) return {failure: L("This plan cannot be changed")}
    // what was said as it began can be put right until it is done or skipped
    const hasStart = !list(out.timeList).length
    const meterOptions = meterChoices(plan.assetId)
    return {
        isNew: false,
        isFixed: true,
        aboutText: plan.thingName ?? plan.placeName,
        mayCount: meterOptions.length > 0 || !!plan.productMeterTypeId,
        ...{meterOptions, hasStart},
        ...offered(),
        values: {
            ...{carePlanId, formFor: CHANGE, expectedRevision: plan.revision, operationKey: ""},
            ...{assetId: plan.assetId || "", facilityId: plan.facilityId || "", planName: plan.name},
            ...{intervalQuantity: numberOf(plan.intervalQuantity), intervalUomId: plan.intervalUomId || "TF_mon"},
            meterIntervalQuantity: numberOf(plan.meterIntervalQuantity),
            productMeterTypeId: plan.productMeterTypeId || meterOptions[0]?.key || "",
            ...{
                lastDoneDay: hasStart ? plan.lastDoneDay || "" : "",
                lastDoneReading: hasStart ? numberOf(plan.lastDoneReading) : ""
            },
            ...{firstDueDay: plan.dueDay || "", firstDueReading: numberOf(plan.dueReading)},
            ...{leadDays: numberOf(plan.ownLeadDays), instructions: plan.instructions || ""}
        }
    }
}
// What a form says, for the service. One that is empty is none, and what the form did not have is left out; null where a number is not clear
function saidIn(form) {
    const numbers = ["intervalQuantity", "meterIntervalQuantity", "lastDoneReading", "firstDueReading", "leadDays"]
    const others = ["intervalUomId", "productMeterTypeId", "lastDoneDay", "firstDueDay"]
    const has = name => form[name] !== undefined && form[name] !== null
    const values = Object.fromEntries([
        ...numbers.filter(has).map(name => [name, typed(form[name])]),
        ...others.filter(has).map(name => [name, textOrNull(form[name])])
    ])
    if (ec.message.hasError()) return null
    if (!values.intervalQuantity) values.intervalUomId = null
    if (!values.meterIntervalQuantity) values.productMeterTypeId = null
    return values
}
const targetIn = ({assetId, facilityId}) => ({assetId: textOrNull(assetId), facilityId: textOrNull(facilityId)})
const isOfBoth = ({assetId, facilityId}) => !!text(assetId) && !!text(facilityId)
const ONE_OF_THEM = "Say what it is for: one thing or one place, and not both"
// The next times in words, as Mantle works them out, for the form as it stands: or what is still to be said
function datesText({leadDays, ...form}) {
    const values = saidIn(form)
    if (!values) {
        const said = ec.message.getErrorsString().trim()
        ec.message.clearErrors()
        return said
    }
    if (!text(form.carePlanId) && !text(form.assetId) && !text(form.facilityId))
        return L("Say what it is for: one thing or one place")
    if (!text(form.carePlanId) && isOfBoth(form)) return L(ONE_OF_THEM)
    if (!values.intervalQuantity && !values.meterIntervalQuantity)
        return L("Say after what time it is due again, or after how much on its meter")
    const ids = text(form.carePlanId) ? {maintenanceScheduleId: form.carePlanId} : targetIn(form)
    const {out, failure} = part(CARE + "find#CareDates", ofPage({...ids, ...values}))
    if (!out || out.message) return out?.message || failure
    const today = todayHere()
    const times = list(out.dateList).map(({day, readingValue}) => {
        const reading = readingValue == null ? null : amountText(readingValue, out.meterUomId)
        const dayWords = day ? Chores().dateText(day, today) : null
        if (dayWords && reading) return says("${day} or at ${reading}", {day: dayWords, reading})
        return dayWords || (reading ? says("At ${reading}", {reading}) : "")
    })
    const needs = ["reading", "newerReading"].includes(out.needsReading) ? needsText(out.needsReading) : null
    if (!times.length) return needs || L("It is not known yet when this is due")
    const [next, ...later] = times
    return [
        says("Next: ${day}.", {day: next}),
        later.length ? says("If it is done then, after it: ${days}.", {days: later.join("; ")}) : null,
        needs && needs + "."
    ]
        .filter(Boolean)
        .join(" ")
}
// Saves the form: answers the id of the plan, or null where it was refused
function save(form) {
    const carePlanId = idsFor(form.formFor, {[CHANGE]: form.carePlanId})?.[CHANGE]
    if (carePlanId == null) return null
    if (!carePlanId && isOfBoth(form)) return void ec.message.addError(L(ONE_OF_THEM))
    const values = saidIn(form)
    if (!values) return null
    const fields = {...values, name: form.planName, instructions: textOrNull(form.instructions)}
    if (carePlanId) {
        const now = part(CARE + "get#CarePlan", ofPage({maintenanceScheduleId: carePlanId}))
        const plan = now.out?.plan
        if (!plan) return void ec.message.addError(now.failure || L("That is not available"))
        const nowWords = joined([plan.name, ruleText(plan), nextText(plan, todayHere())])
        fields.maintenanceScheduleId = carePlanId
        fields.expectedRevision = isAsRead(plan, form.expectedRevision)
            ? text(form.expectedRevision)
            : revisionFor(carePlanId, form.expectedRevision, plan.revision, nowWords)
        if (!fields.expectedRevision) return null
    } else Object.assign(fields, {...targetIn(form), operationKey: textOrNull(form.operationKey)})
    const out = call(CARE + "store#CarePlan", ofPage(fields))
    if (ec.message.hasError()) return null
    tell(L(carePlanId ? "Saved" : "The plan is made"))
    // of work that somebody has
    if (out.message) tell(out.message, "warning")
    return out.maintenanceScheduleId
}

// ===== a service that counts for a plan =====
// The plans that one counts for, before it is written down (a thing or a place) or after (workEffortId): {options, needsMeter}; null for none
function creditOf(target) {
    const {out} = part(CARE + "find#CarePlansToCredit", ofPage(target))
    const plans = list(out?.planList)
    if (!plans.length) return null
    return {
        options: plans.map(row => ({
            key: row.maintenanceScheduleId,
            text:
                row.needsReading && row.meterText
                    ? says("${plan} (by ${meter})", {plan: row.name, meter: row.meterText})
                    : row.name
        })),
        needsReading: plans.some(row => row.needsReading),
        // the meters that they go by, for a form that asks for one
        meterText: [...new Set(plans.map(row => row.meterText).filter(Boolean))].join(", ")
    }
}
// The form of the page of what was done
function creditForm(workEffortId) {
    const found = creditOf({workEffortId: textOrNull(workEffortId)})
    return found
        ? {...found, values: {workEffortId, creditPlanId: found.options[0].key, creditReading: "", creditReason: ""}}
        : {failure: L("There is no plan that this can count for")}
}
// What is written down already counts for a plan too
function credit({workEffortId, carePlanId, creditReading, creditReason}) {
    const meterValue = typed(creditReading)
    if (meterValue == null) return
    const given = {workEffortId, maintenanceScheduleId: textOrNull(carePlanId), meterValue: meterValue || null}
    if (!given.maintenanceScheduleId) return ec.message.addError(L("Choose the plan that it counts for"))
    call(CARE + "credit#CarePlan", ofPage({...given, readingReason: textOrNull(creditReason)}))
    if (!ec.message.hasError()) tell([L("It counts for the plan"), thenText(carePlanId)].filter(Boolean).join(". "))
}
// The type of the meter that a plan goes by
const meterOfPlan = carePlanId =>
    part(CARE + "get#CarePlan", ofPage({maintenanceScheduleId: carePlanId})).out?.plan?.productMeterTypeId || null
// The plan that work is of, for its page: {carePlanId, planName}
function planOfWork(order) {
    const {maintenanceScheduleId} = order || {}
    const row = maintenanceScheduleId && sees() ? lib.one(SCHEDULE, {maintenanceScheduleId}) : null
    return row?.organizationPartyId === here() ? {carePlanId: maintenanceScheduleId, planName: row.scheduleName || ""} : null
}

;({
    ...{hasAny, mayPlan, find, openOf, atHome, ahead, dueOf, planOf, act, formOf, meterChoices, datesText, save},
    ...{creditOf, creditForm, credit, planOfWork, meterOfPlan, ruleText, nextText, needsText, asking, DIALOGS, READING, rowOf}
})
