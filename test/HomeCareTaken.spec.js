// Care that somebody has, and what Today and the page of its plan say of it (plan/design-home-auto.md §8.5; service/ironstone/home/RepairToday.js, CarePages.js): taken some days before its day it stays on the day of who
// took it, a row reads the same before the job made its work and after, the page says who has it, and a source that fails leaves the rest of the day. Bob and Carol do the repairs of the Jones household; Sam, a child, is
// given rights by hand. Run: ./moq test mr-home --spec HomeCareTaken
const kit = ec.resource.script("component://mr-home/test/HomeSpecLib.js").lib({prefix: "HQE", call, login, signedInAgo})
const {id, make, rows, system} = kit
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

const {walk, has} = ec.resource.script("component://mr-home/test/HomeWalkLib.js")
const {visit} = walk({...kit, login, logout, call, home: id("JONES")})
const DETAIL = "HomeAndAuto/Care/CarePlanDetail"
const lineOf = ({lines}, title) => lines.find(line => line.includes(title))
const makeWork = maintenanceScheduleId =>
    store("BOB", C + "make#CareWork", {maintenanceScheduleId, expectedRevision: planNow(maintenanceScheduleId).revision})
const pagesOf = (name, body) =>
    inAuto(name, () => body(ec.resource.script("component://mr-home/service/ironstone/home/CarePages.js")))

spec({
    stepwise: true,
    setupSpec() {
        Object.assign(at, people())
        at.car = store("BOB", "store#Belonging", {assetName: "Car", classEnumId: "AsClsPassengerVeh"}).assetId
        store("BOB", "record#AssetReading", {assetId: at.car, meterValue: "50000", readingDay: day(-3)})
        at.boat = store("BOB", "store#Belonging", {assetName: "Boat", classEnumId: "AsClsBoat"}).assetId
        at.filter = plan("Filter", {...YEAR, facilityId: at.garage, firstDueDay: day(5), leadDays: 7})
        at.wash = plan("Wash", {...YEAR, assetId: at.car, lastDoneDay: day(-380)})
        at.wax = plan("Wax", {...YEAR, assetId: at.car, firstDueDay: day(0)})
        at.oil = plan("Oil", {meterIntervalQuantity: 100, assetId: at.car, lastDoneDay: day(-9), lastDoneReading: 49000})
        at.grease = plan("Grease", {meterIntervalQuantity: 50, assetId: at.boat})
    }
})

feature("a row of care reads the same before its work is made and after, also for who reads in another zone", {
    when() {
        const titles = ["Filter", "Wash", "Wax", "Oil"]
        const all = () => (view => titles.map(title => lineOf(view, title)))(told("CAROL"))
        const kinds = () => (view => titles.map(title => itemOf(view, title)?.kind).join())(told("CAROL"))
        const before = all()
        const made = [at.filter, at.wash, at.wax, at.oil].map(each => makeWork(each).isChanged)
        const after = all()
        const {userId} = rows("moqui.security.UserAccount", {partyId: id("CAROL")})[0]
        const zoned = timeZone => system(() => call("update#moqui.security.UserAccount", {userId, timeZone}))
        zoned("Pacific/Kiritimati")
        const far = all()
        zoned("Pacific/Pago_Pago")
        const back = all()
        zoned(null)
        return {before, made, after, far, back, kinds: kinds(), counted: badge("CAROL")}
    },
    then({before, made, after, far, back, kinds, counted}) {
        before.filter(line => !line).length == 0
        before[0].endsWith(", Garage, take") == true
        made == [true, true, true, true]
        after == before
        far == before
        back == before
        kinds == "care,care,care,care"
        counted == "0,0"
    }
})

feature(
    "care that is taken before its day is on the day of who took it, with its day, and counts; not once another day was chosen for it",
    {
        when() {
            const taken = act("CAROL", itemOf(told("CAROL"), "Filter"), "take")
            const [carols, bobs] = [told("CAROL"), told("BOB")]
            const counted = [badge("CAROL"), badge("BOB")].join(" ")
            const {openWorkEffortId: workEffortId} = planNow(at.filter)
            const moved = inAuto("BOB", () => {
                const {read, revisionOf} = ec.resource.script("component://mr-mantle/service/mantle/work/HouseholdRepairs.js")
                const expectedRevision = revisionOf(read({workEffortId}))
                return service("ironstone.home.RepairServices.take#Repair", {
                    workEffortId,
                    expectedRevision,
                    who: "person",
                    partyId: id("CAROL"),
                    day: day(3)
                })
            })
            return {
                taken,
                line: lineOf(carols, "Filter"),
                bobs: lineOf(bobs, "Filter"),
                counted,
                moved,
                later: lineOf(told("CAROL"), "Filter"),
                now: badge("CAROL")
            }
        },
        then({taken, line, bobs, counted, moved, later, now}) {
            taken.message == "You do Filter"
            line.startsWith("today: Filter, Planned for ") == true
            line.endsWith("Garage, start+done") == true
            bobs == undefined
            counted == "1,0 0,0"
            moved.error == undefined
            later == undefined
            now == "0,0"
        }
    }
)

feature("the page of a plan says who has its work, Done asks before it takes that over, and a press that lost to it names them", {
    when() {
        const page = name => visit(name, go => go.page(DETAIL, {carePlanId: at.wash}))
        const nobody = has(page("BOB"), "Nobody has it yet")
        // as the page was before its work was made, which is no change, and as it was before Carol had it
        const plan = planNow(at.wash)
        const old = plan.revisionBefore
        const passes = store("BOB", C + "pause#CarePlan", {
            maintenanceScheduleId: at.wax,
            expectedRevision: planNow(at.wax).revisionBefore
        }).isChanged
        act("CAROL", itemOf(told("CAROL"), "Wash"), "take")
        const lost = [old, plan.revision].map(expectedRevision =>
            store("BOB", C + "skip#CarePlan", {maintenanceScheduleId: at.wash, expectedRevision, reason: "No"})
        )
        const form = name => pagesOf(name, pages => ({text: pages.planOf({carePlanId: at.wash}).doneForm.takenOverText})).text
        return {
            nobody,
            passes,
            lost,
            carols: has(page("CAROL"), "It is yours now", "Who had it is told"),
            bobs: has(page("BOB"), "It is with CAROL Jones now.", "Who had it is told."),
            forms: [form("BOB"), form("CAROL")]
        }
    },
    then({nobody, passes, lost, carols, bobs, forms}) {
        nobody == "Nobody has it yet"
        passes == true
        lost.map(each => each.isChanged) == [false, false]
        lost[0].message == "CAROL Jones has this now. It is due. Nothing was changed."
        lost[1].message == lost[0].message
        carols == "It is yours now"
        bobs == "It is with CAROL Jones now.,Who had it is told."
        forms == ["It is with CAROL Jones now. Who had it is told.", null]
    }
})

feature("where the plans or the papers cannot be read, the repairs are on the day all the same", {
    when() {
        // the one service is asked as one that fails for want of what it needs, whichever way it is called
        const [plans, papers] = [C + "find#CarePlans", "mantle.product.BelongingServices.find#AssetPapers"]
        const ways = [
            [ec.resource.script("component://framework/service/org/moqui/admin/AdminCalls.js"), "read"],
            [ec.resource.script("component://mr-mantle/service/mantle/ledger/EntityLib.js"), "call"]
        ]
        const were = ways.map(([script, name]) => script[name])
        const [asked, named] = [[], []]
        const dayWithout = broken => {
            ways.forEach(([script, name], n) => {
                script[name] = (service, ...rest) => {
                    if (service === broken) asked.push(service)
                    return were[n](service === broken ? C + "get#CarePlan" : service, ...rest)
                }
            })
            try {
                // what it says that it could not read, to who would have seen it
                const missing = name =>
                    inDay(name, () => {
                        ec.context.put("failedParts", [])
                        ec.resource.script("component://mr-home/service/ironstone/home/RepairToday.js").items()
                        return {text: Array.from(ec.context.get("failedParts")).join()}
                    }).text
                named.push(["CAROL", "LEO", "GUS"].map(missing).join("|"))
                return inDay("CAROL", () => {
                    const source = ec.resource.script("component://mr-home/service/ironstone/home/RepairToday.js")
                    const titles = Array.from(source.items(), item => item.title)
                    return {text: [titles.includes("Wash"), titles.includes("Belt"), source.counts().today].join()}
                })
            } finally {
                ways.forEach(([script, name], n) => (script[name] = were[n]))
            }
        }
        plan("Belt", {...YEAR, assetId: at.car, firstDueDay: day(0)})
        const days = [null, plans, papers].map(broken => (out => out.text ?? out.error)(dayWithout(broken)))
        // and the day itself, where the papers fail for more days than they can be asked for
        const settings = {organizationPartyId: id("JONES")}
        system(() => make("ironstone.home.HomeAutoSettings", {...settings, paperDays: 9999}))
        const {failedList, groups} = inDay("CAROL", () => service(T + "get#TodayView", {sourceServiceNames: SOURCES}))
        system(() => call("update#ironstone.home.HomeAutoSettings", {...settings, paperDays: 30}))
        const failed = [Array.from(failedList).join(), Array.from(groups).length > 0].join()
        return {days, named, failed, asked: new Set(asked).size}
    },
    then({days, named, failed, asked}) {
        failed == "The list of papers that end soon,true"
        named == ["||", "The care that is due||", "The list of papers that end soon||"]
        days == ["true,true,1", "true,false,1", "true,true,1"]
        asked == 2
    }
})

feature(
    "each right that care asks for on Today is asked: who sees and does repairs alone is told of no plan, and who may not write a reading of no meter",
    {
        when() {
            const PERMISSION = "mantle.party.OrganizationPermission"
            const give = userPermissionId =>
                system(() =>
                    make(PERMISSION, {
                        userId: id("SAM"),
                        partyId: id("SAM"),
                        organizationPartyId: id("JONES"),
                        userPermissionId,
                        fromDate: 0
                    })
                )
            const seen = () => {
                const view = inDay("SAM", () => service(T + "get#TodayView", {sourceServiceNames: SOURCES}))
                const titles = Array.from(view.groups || []).flatMap(group => Array.from(group.items, item => item.title))
                return [
                    view.error,
                    Array.from(view.failedList || []).length,
                    titles.includes("Belt"),
                    titles.includes("Read the meter of Boat")
                ].join()
            }
            const isSeen = (...permissions) => {
                system(() =>
                    ec.entity
                        .find(PERMISSION)
                        .condition({userId: id("SAM"), organizationPartyId: id("JONES")})
                        .condition(
                            "userPermissionId",
                            "in",
                            ["VIEW", "EXECUTE", "SUPERVISE", "RESOURCE_EDIT"].map(name => "MAINTENANCE_" + name)
                        )
                        .deleteAll()
                )
                for (const permission of permissions) give("MAINTENANCE_" + permission)
                return seen()
            }
            return {
                noSupervise: isSeen("VIEW", "EXECUTE", "RESOURCE_EDIT"),
                noExecute: isSeen("VIEW", "SUPERVISE", "RESOURCE_EDIT"),
                noEdit: isSeen("VIEW", "EXECUTE", "SUPERVISE"),
                all: isSeen("VIEW", "EXECUTE", "SUPERVISE", "RESOURCE_EDIT")
            }
        },
        then({noSupervise, noExecute, noEdit, all}) {
            noSupervise == ",0,false,false"
            noExecute == ",0,false,false"
            noEdit == ",0,true,false"
            all == ",0,true,true"
        }
    }
)

feature("a plan by a meter alone names no day to be told before, and one of a thing and a place at once is refused with both", {
    when() {
        const told = carePlanId =>
            pagesOf("BOB", pages => ({text: Array.from(pages.planOf({carePlanId}).lines, line => line.nameText).join()})).text
        const both = {planName: "Both", assetId: at.car, facilityId: at.garage, intervalQuantity: "1", intervalUomId: "TF_yr"}
        const sent = visit("BOB", go => ({
            dates: go.text("HomeAndAuto/Care/CarePlanForm/dates", both),
            error: go.post("HomeAndAuto/Care/CarePlanForm/save", {formFor: "new", operationKey: "both", ...both}).error
        }))
        return {
            meter: told(at.oil),
            days: told(at.filter),
            ...sent,
            made: rows("mantle.work.maintenance.MaintenanceSchedule", {organizationPartyId: id("JONES"), scheduleName: "Both"})
                .length
        }
    },
    then({meter, days, dates, error, made}) {
        meter.includes("Told before") == false
        days.includes("Told before") == true
        dates.includes("one thing or one place, and not both") == true
        error.includes("one thing or one place, and not both") == true
        made == 0
    }
})
