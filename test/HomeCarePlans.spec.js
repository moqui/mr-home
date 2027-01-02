// The care plans of a home (plan/design-home-auto.md §8.4, §8.5; service/ironstone/home/CarePages.js): planned on a form with the next times in words, listed by what is due first, done, skipped, paused and ended on the page
// of each, also by a meter that has to be read first, and on the pages of the thing, the place and the vehicle. Bob organizes the Jones household, Carol is a member of it, Sam is a child with Home & Auto, Leo one with Chores
// alone and Gus a guest. Run: ./moq test mr-home --spec HomeCarePlans
const kit = ec.resource.script("component://mr-home/test/HomeSpecLib.js").lib({prefix: "HQB", call, login, signedInAgo})
const {id, rows} = kit
const {walk, has, hidden} = ec.resource.script("component://mr-home/test/HomeWalkLib.js")
const {visit} = walk({...kit, login, logout, call, home: id("JONES")})
const {people, inAuto, store, code} = ec.resource.script("component://mr-home/test/HomeBelongingFixture.js").belongings(kit)
const CARE = "HomeAndAuto/Care/"
const DETAIL = CARE + "CarePlanDetail"
const at = {}
const day = days => {
    const today = ec.resource.script("component://mr-home/service/ironstone/home/Chores.js").todayIn(id("JONES"))
    return ec.resource.script("component://mr-mantle/service/mantle/ledger/EntityLib.js").addDays(today, days)
}
const planIn = (name, carePlanId) => inAuto(name, () => ({...pages().planOf({carePlanId})}))
const pages = () => ec.resource.script("component://mr-home/service/ironstone/home/CarePages.js")
const schedule = scheduleName =>
    rows("mantle.work.maintenance.MaintenanceSchedule", {scheduleName, organizationPartyId: id("JONES")})[0]
        ?.maintenanceScheduleId
// What the form of the page sends
const NEW = {formFor: "new", intervalUomId: "TF_mon"}
const plans = (go, values) => go.post(CARE + "CarePlanForm/save", {...NEW, operationKey: values.planName, ...values}).error || ""
// as its page has it now, in the session of who reads it
const revisionOf = (go, carePlanId) => hidden(go.page(DETAIL, {carePlanId}), "expectedRevision")
const post = (go, verb, carePlanId, values) =>
    go.post(DETAIL + "/" + verb, {carePlanId, expectedRevision: revisionOf(go, carePlanId), ...values}).error || ""
const done = (go, carePlanId, values) => post(go, "done", carePlanId, {readingDay: day(0), ...values})

spec({
    stepwise: true,
    setupSpec() {
        Object.assign(at, people())
        at.car = store("BOB", "store#Belonging", {assetName: "Red <b>car</b>", classEnumId: "AsClsPassengerVeh"}).assetId
        store("BOB", "record#AssetReading", {assetId: at.car, meterValue: "50000", readingDay: day(-5)})
        at.boiler = store("BOB", "store#Belonging", {assetName: "Boiler", facilityId: at.garage}).assetId
    }
})

feature(
    "with no plan there is no Care in the menu, and who plans begins on the start page; the form says the next times as Mantle has them",
    {
        when() {
            const first = ["BOB", "SAM"].map(name =>
                visit(name, go => has(go.page("HomeAndAuto/Home"), "Plan care", "Care that is due"))
            )
            const menu = () => inAuto("BOB", () => ({is: pages().hasAny()})).is
            const before = menu()
            const told = visit("BOB", go => {
                const dates = values =>
                    go.text(CARE + "CarePlanForm/dates", {assetId: at.car, intervalUomId: "TF_mon", ...values})
                const said = [
                    dates({}),
                    dates({intervalQuantity: "12", meterIntervalQuantity: "15,000"}),
                    dates({intervalQuantity: "12", lastDoneDay: day(3)}),
                    dates({meterIntervalQuantity: "15000", assetId: at.boiler}),
                    dates({meterIntervalQuantity: "much"})
                ]
                const made = [
                    plans(go, {
                        planName: "Oil & filter",
                        assetId: at.car,
                        ...{intervalQuantity: "12", meterIntervalQuantity: "15,000", instructions: "4 liters"}
                    }),
                    plans(go, {
                        planName: "Burner",
                        assetId: at.boiler,
                        intervalQuantity: "1",
                        intervalUomId: "TF_yr",
                        lastDoneDay: day(-400)
                    }),
                    plans(go, {planName: "Sweep", facilityId: at.garage, intervalQuantity: "2", intervalUomId: "TF_wk"}),
                    plans(go, {planName: "", assetId: at.car, intervalQuantity: "1"}),
                    plans(go, {planName: "No rule", assetId: at.car})
                ]
                for (const name of ["Oil & filter", "Burner", "Sweep"]) at[name] = schedule(name)
                return {said, made, form: go.page(CARE + "CarePlanForm", {assetId: at.car})}
            })
            return {...told, first, before, after: menu()}
        },
        then({first, before, after, said, made, form}) {
            first == ["Plan care,Care that is due", ""]
            before == false
            after == true
            said[0] == "Say after what time it is due again, or after how much on its meter"
            said[1].includes("or at 65,000 km") == true
            said[1].includes("If it is done then, after it: ") == true
            said[1].includes("or at 80,000 km; ") == true
            said[2] == "Give today or an earlier day"
            said[3].startsWith("This has no meter that counts") == true
            said[4].startsWith("much is not clear as a number") == true
            made.slice(0, 3) == ["", "", ""]
            made[3].length > 0
            code(made[4]).length > 0
            has(form, "Red <b>car</b>", "For which thing?") == "Red <b>car</b>"
        }
    }
)

feature("the list has what is due first with its rule in a sentence; a child, a guest and another household are shown none", {
    when() {
        const list = visit("CAROL", go => ({
            page: go.page(CARE + "Find"),
            due: go.page(CARE + "Find", {show: "due"}),
            car: go.page(CARE + "Find", {assetId: at.car}),
            file: go.file(CARE + "Find")
        }))
        const rowsIn = inAuto("CAROL", () => ({
            list: pages()
                .find({})
                .planList.map(row => [row.planName, row.state, row.ruleText].join(": "))
        }))
        const others = ["SAM", "GUS"].map(name =>
            visit(name, go => has(go.page(CARE + "Find") + go.page(DETAIL, {carePlanId: at.Burner}), "Burner", "Sweep", "Boiler"))
        )
        others.push(visit("CAROL", go => has(go.page(DETAIL, {carePlanId: at.Burner}), "Boiler", "Every year"), id("SMITH")))
        return {...list, rowsIn: Array.from(rowsIn.list), others}
    },
    then({page, due, car, file, rowsIn, others}) {
        rowsIn ==
            [
                "Burner: late: Every year",
                "Sweep: later: Every 2 weeks",
                "Oil & filter: later: Every 12 months or 15,000 km, whichever is first"
            ]
        has(page, "Burner", "Sweep", "Oil & filter", "Red <b>car</b>") == "Burner,Sweep,Oil & filter,Red <b>car</b>"
        has(due, "Burner", "Sweep", "Oil & filter") == "Burner"
        has(car, "Sweep", "Oil & filter") == "Oil & filter"
        has(file, "Burner", "Every 2 weeks") == "Burner,Every 2 weeks"
        others.join("|") == "||"
    }
})

feature("done now asks for the reading of its meter and counts from it, and a form that came second keeps what was typed", {
    when() {
        const oil = at["Oil & filter"]
        const seen = visit("BOB", go => {
            const page = go.page(DETAIL, {carePlanId: oil})
            const old = revisionOf(go, oil)
            const sent = [done(go, oil, {}), done(go, oil, {meterValue: "49000"}), done(go, oil, {meterValue: "51,200"})]
            const late = go.post(DETAIL + "/done", {carePlanId: oil, expectedRevision: old, meterValue: "51300"}).error || ""
            const turned = go.page(DETAIL, {carePlanId: oil, asOf: old, _openDialog: "CareDoneDialog"})
            return {page, sent, late, turned}
        })
        return {...seen, now: planIn("BOB", oil)}
    },
    then({page, sent, late, turned, now}) {
        has(page, "Every 12 months or 15,000 km, whichever is first", "4 liters", "Done now", "Skip this time", "Pause") ==
            "Every 12 months or 15,000 km, whichever is first,4 liters,Done now,Skip this time,Pause"
        code(sent[0]) == "READING_REQUIRED"
        sent[1].length > 0
        sent[2] == ""
        late.includes("What you typed is still there.") == true
        has(turned, "since you read it. This is how it is now.") == "since you read it. This is how it is now."
        now.nextText.endsWith("or at 66,200 km") == true
        now.timeList.length == 1
        now.timeList[0].readingText == "51,200 km"
    }
})

feature("a time is skipped with a reason; a plan is paused, goes on, is changed and ends, and each is said", {
    when() {
        const sweep = at.Sweep
        const press = (verb, values) => visit("BOB", go => post(go, verb, sweep, values))
        const stateNow = () => planIn("BOB", sweep).state
        const skips = [press("skip", {skipReason: ""}), press("skip", {skipReason: "It <i>rained</i>"})]
        const states = [press("press", {verb: "pause"}), stateNow(), press("press", {verb: "resume"}), stateNow()]
        const change = {formFor: "change", carePlanId: sweep, intervalQuantity: "3", intervalUomId: "TF_wk"}
        const changed = visit("BOB", go => {
            const expectedRevision = hidden(go.page(CARE + "CarePlanForm", {carePlanId: sweep}), "expectedRevision")
            return ["Sweep it", "Mop it", "Mop it"].map(planName => plans(go, {...change, planName, expectedRevision}))
        })
        const now = planIn("BOB", sweep)
        press("end", {endReason: "We moved"})
        const left = visit("BOB", go => go.page(CARE + "Find", {words: "mop"}))
        return {skips, states, changed, now, ended: planIn("BOB", sweep), left}
    },
    then({skips, states, changed, now, ended, left}) {
        skips[0].length > 0
        skips[1] == ""
        states == ["", "paused", "", "later"]
        changed[0] == ""
        changed[1].includes("What you typed is still there.") == true
        changed[2] == ""
        now.plan.name == "Mop it"
        now.ruleText == "Every 3 weeks"
        now.timeList.map(row => row.kindText + ": " + row.reasonText).join() == "Skipped: It <i>rained</i>"
        ended.state == "ended"
        ended.endReason == "We moved"
        has(left, "Mop it") == ""
    }
})

feature(
    "the page of a vehicle has its plans under Service, that of a thing under Care, and that of a place with its repairs; the cards say what is next",
    {
        when() {
            const V = "HomeAndAuto/Vehicles/"
            store("BOB", "mantle.work.CarePlanServices.store#CarePlan", {
                name: "Belt",
                assetId: at.car,
                intervalQuantity: 1,
                intervalUomId: "TF_yr",
                lastDoneDay: day(-380)
            })
            return visit("CAROL", go => ({
                service: has(go.page(V + "VehicleDetail/Service", {assetId: at.car}), "Planned care", "Oil & filter", "Belt"),
                now: has(go.page(V + "VehicleDetail/Now", {assetId: at.car}), "Belt", "Oil & filter"),
                cards: has(go.page(V + "Find"), "Belt: Since"),
                thing: has(
                    go.page("HomeAndAuto/Belongings/BelongingDetail/Chores", {assetId: at.boiler}),
                    "Planned care",
                    "Every year"
                ),
                place: has(go.page("HomeAndAuto/Places/PlaceDetail/Repairs", {facilityId: at.garage}), "Planned care", "Boiler"),
                home: has(go.page("HomeAndAuto/Home"), "Care that is due", "Burner", "Belt", "Oil & filter")
            }))
        },
        then(seen) {
            seen.service == "Planned care,Oil & filter,Belt"
            seen.now == "Belt"
            seen.cards == "Belt: Since"
            seen.thing == "Planned care,Every year"
            seen.place == "Planned care,Boiler"
            seen.home == "Care that is due,Burner,Belt"
        }
    }
)
