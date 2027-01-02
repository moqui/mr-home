// The week of Everyone as a grid, its PDF and turns that last a week (plan/design-home-auto.md §4.3, §4.8, §13; service/ironstone/home/ChoreWeek.js, Chores.js): who sees which chores on which days, what the paper has and
// what it leaves out, the week of the household, and how long a turn lasts in the form and in words. Which day and whose turn is mr-mantle's ChoreRounds. Bob arranges the chores of the Jones household, Carol and the child Sam live there,
// Gus is a guest with Chores, Lee has left, Pat works for Bob Jones Consulting.
// Run: ./moq test mr-home --spec HomeChoreGrid
const lib = ec.resource.script("component://mr-mantle/service/mantle/ledger/EntityLib.js")
const kit = ec.resource.script("component://mr-home/test/HomeSpecLib.js").lib({prefix: "HWG", call, login, signedInAgo})
const {id, make, rows, system, organization, person, joins, doing} = kit
const {walk, has} = ec.resource.script("component://mr-home/test/HomeWalkLib.js")
const {visit} = walk({...kit, login, logout, call, home: id("JONES")})
const {inHousehold} = ec.resource.script("component://mr-mantle/service/mantle/Access.js")
const words = ec.resource.script("component://mr-home/service/ironstone/home/Chores.js")
const grid = ec.resource.script("component://mr-home/service/ironstone/home/ChoreWeek.js")
const C = "mantle.work.ChoreServices."
const WEEK = "Chores/Everyone"
// Wednesday, January 6, 2049, noon where the household is
const NOON = Date.UTC(2049, 0, 6, 18)
const at = {}
const service = (name, parameters = {}) => ec.service.sync().name(name).parameters(parameters).call() || {}
const inChores = (name, body, millis = NOON) =>
    doing(
        name,
        () =>
            inHousehold(id("JONES"), () => {
                const householdPartyId = id("JONES")
                const householdContext = service("ironstone.home.ContextServices.get#HouseholdContext", {
                    householdPartyId,
                    appKey: "Chores"
                })
                ec.context.putAll({
                    householdPartyId,
                    householdContext,
                    ...lib.pick(householdContext, ["capabilities", "experience"])
                })
                ec.user.setEffectiveTime(millis)
                try {
                    return body(householdPartyId)
                } finally {
                    ec.user.setEffectiveTime(null)
                }
            }),
        0,
        "Chores"
    )
const line = ({name, more}) => [name, ...more].join(" · ")
// {days, rows: "who | Mon | Tue …"}
const gridOf = (name, asked = {}) =>
    inChores(name, householdPartyId => {
        const {days, rows: people, doneRow, ...page} = grid.week({householdPartyId, ...asked})
        const said = row => [row.name, ...row.cells.map(cell => cell.map(line).join("; "))].join(" | ")
        return {
            days: days.map(({name: day, date}) => [day, date].join(" ").trim()).join(),
            rows: people.map(said),
            done: doneRow && said(doneRow),
            ...page
        }
    })
const paperOf = (name, asked = {}) => inChores(name, householdPartyId => grid.paper({householdPartyId, ...asked}).page)

spec({
    stepwise: true,
    setupSpec() {
        system(() => {
            organization("JONES", true)
            organization("SMITH", true)
            make("mantle.party.PartySetting", {
                partyId: id("JONES"),
                partySettingTypeId: "OrganizationTimeZone",
                settingValue: "America/Chicago"
            })
            for (const name of ["BOB", "CAROL", "SAM", "GUS", "LEE", "PAT"]) person(name, true)
            joins("BOB", "JONES", "Member", "ORGANIZER")
            joins("CAROL", "JONES", "Member", "MEMBER")
            joins("SAM", "JONES", "Child", "CHILD")
            at.gus = joins("GUS", "JONES", "Guest", "GUEST")
            at.lee = joins("LEE", "JONES", "Member", "MEMBER")
            joins("PAT", "SMITH", "Member", "ORGANIZER")
            make("moqui.security.UserGroupMember", {userGroupId: "BOSS_USERS", userId: id("PAT"), fromDate: 0})
        })
        visit("BOB", go => go.post("Household/Access/switchApp", {householdMemberId: at.gus, switchKey: "Chores", on: "Y"}))
    }
})

feature("the grid has each day of a chore with whose it is then, the same for whoever sees it, and a guest what names them", {
    when() {
        const daily = {scheduleEnumId: "ChsDays", rrule: "FREQ=DAILY"}
        const one = name => ({assignmentEnumId: "ChaOne", partyIdList: [id(name)]})
        const turns = (...names) => ({assignmentEnumId: "ChaTurns", partyIdList: names.map(id)})
        const on = (name, millis, list) =>
            inChores(name, () => list.forEach(([choreName, more]) => service(C + "store#Chore", {choreName, ...more})), millis)
        on("BOB", NOON - 2 * 86400000, [
            [
                "Dishes",
                {...daily, ...turns("SAM", "CAROL"), turnPeriodEnumId: "ChtWeek", dueTime: "18:00", firstDueDate: "2049-01-06"}
            ],
            [
                'Mop the "hall" & {{stairs}}',
                {...daily, ...one("SAM"), rrule: "FREQ=WEEKLY;BYDAY=MO,FR", firstDueDate: "2049-01-04"}
            ],
            ["Wash the car", {...daily, ...one("CAROL"), rrule: "FREQ=WEEKLY", firstDueDate: "2049-01-04"}],
            [
                "Water the plants",
                {
                    ...turns("GUS", "BOB"),
                    scheduleEnumId: "ChsAfterDone",
                    intervalQuantity: 1,
                    intervalUomId: "TF_day",
                    firstDueDate: "2049-01-08"
                }
            ],
            ["Rake", {...daily, assignmentEnumId: "ChaAnyone", rrule: "FREQ=WEEKLY", firstDueDate: "2049-01-09"}],
            ["擦窗户", {scheduleEnumId: "ChsWhenever", ...one("BOB")}]
        ])
        inChores(
            "CAROL",
            () => {
                const {choreId} = rows("mantle.work.chore.Chore", {
                    choreName: "Wash the car",
                    organizationPartyId: id("JONES")
                })[0]
                const {workEffortId} = rows("mantle.work.chore.ChoreOccurrence", {choreId})[0]
                words.act("complete", {workEffortId, clientRef: "HWGcar"})
            },
            NOON - 86400000
        )
        at.bob = gridOf("BOB")
        at.sam = gridOf("SAM")
        at.gus2 = gridOf("GUS")
        at.next = gridOf("SAM", {week: "next"})
        at.carol = gridOf("SAM", {who: id("CAROL"), week: "next"})
        at.papers = {bob: paperOf("BOB"), gus: paperOf("GUS"), next: paperOf("SAM", {week: "next", who: "anyone"})}
    },
    then() {
        at.bob.days == "Mon Jan 4,Tue Jan 5,Wed Jan 6,Thu Jan 7,Fri Jan 8,Sat Jan 9,Sun Jan 10,Any time"
        const dishes = "Dishes · 6:00 PM"
        at.bob.rows ==
            [
                "BOB Jones |  |  |  |  |  |  |  | 擦窗户",
                "GUS Jones |  |  |  |  | Water the plants |  |  | ",
                `SAM Jones |  |  | Mop the "hall" & {{stairs}} · Since Monday; ${dishes} | ${dishes} | Mop the "hall" & {{stairs}}; ${dishes} | ${dishes} | ${dishes} | `,
                "Anyone |  |  |  |  |  | Rake |  | "
            ]
        // by its day alone, with who did it as the list says it, in no row of a person
        at.bob.done == "Done |  | Wash the car · CAROL Jones did it |  |  |  |  |  | "
        at.bob.hasUnknown == true
        String(at.sam.rows) == String(at.bob.rows)
        at.gus2.rows == ["GUS Jones |  |  |  |  | Water the plants |  | "]
        at.gus2.done == null
        at.gus2.filters.who.map(({text}) => text) == ["GUS Jones"]
        at.next.days.startsWith("Mon Jan 11,")
        at.next.rows[1] ==
            `CAROL Jones | Wash the car; ${dishes} | ${dishes} | ${dishes} | ${dishes} | ${dishes} | ${dishes} | ${dishes} | `
        at.next.done == null
        at.carol.rows == [at.next.rows[1]]
        // the paper: from today on, as text, and nothing of what is over
        const {bob, gus, next} = at.papers
        has(bob, "JONES HWG, Jan 6 to Jan 10", "Wed", "擦窗户", "Mop the &quot;hall&quot; &amp; ", "6:00 PM", "Anyone") ==
            "JONES HWG, Jan 6 to Jan 10,Wed,擦窗户,Mop the &quot;hall&quot; &amp; ,6:00 PM,Anyone"
        has(bob, "Since", "Wash", "did it", ">Mon<", ">Tue<", "size:letter") == ""
        has(bob, "size:A4 landscape") == "size:A4 landscape"
        has(gus, "Water the plants", "SAM", "BOB", "Dishes", "Anyone") == "Water the plants"
        has(next, "Rake", "Dishes", "CAROL") == "Rake"
    }
})

feature("the page and its PDF open for who is of the household and has Chores, as the household's week and paper are", {
    when() {
        const then = (name, steps, household) =>
            visit(
                name,
                go => {
                    ec.user.setEffectiveTime(NOON)
                    try {
                        return steps(go)
                    } finally {
                        ec.user.setEffectiveTime(null)
                    }
                },
                household
            )
        const pdf = (go, more = {}) => String(go.headers(WEEK + "/pdf", more, "Content-Type")[0]).split(";")[0]
        const seen = go =>
            [
                pdf(go),
                has(
                    go.page(WEEK, {as: "grid"}),
                    "SAM Jones: Dishes",
                    "SAM Jones: Mop",
                    "Water the plants",
                    "Each day shows whose turn"
                )
            ].join()
        at.seen = Object.fromEntries(["BOB", "GUS", "LEE"].map(name => [name, then(name, seen)]))
        const ofJones = {householdPartyId: id("JONES")}
        const refused = go =>
            [
                pdf(go, ofJones) === "application/pdf",
                has(go.page(WEEK, {as: "grid", ...ofJones}), "Dishes", "Each day shows")
            ].join()
        at.outside = then("PAT", refused, id("SMITH"))
        system(() =>
            kit.change("mantle.party.HouseholdProfile", {organizationPartyId: id("JONES"), unitSystemEnumId: "HusUsCustomary"})
        )
        const saved = visit(
            "CAROL",
            go => go.post("Household/Settings/saveHousehold", {newName: "JONES", weekStartDay: "7"}).error || ""
        )
        const wrong = visit(
            "BOB",
            go => go.post("Household/Settings/saveHousehold", {newName: "JONES", weekStartDay: "3"}).error || ""
        )
        visit("BOB", go => go.post("Household/Settings/saveHousehold", {newName: "JONES", weekStartDay: "7"}))
        at.saves = [saved, wrong].map(error => has(error, "PERMISSION_DENIED", "starts on Monday, Saturday or Sunday"))
        at.sunday = {
            days: gridOf("SAM").days,
            list: inChores("SAM", householdPartyId => words.everyone({householdPartyId}).weekText),
            paper: has(paperOf("SAM"), "size:letter", "size:A4")
        }
        at.turns = gridOf("SAM")
            .rows.map(row => row.split(" | "))
            .map(([name, ...cells]) => name.split(" ")[0] + cells.map(cell => (cell.includes("Dishes") ? "x" : ".")).join(""))
        at.turnsNext = gridOf("SAM", {week: "next"})
            .rows.filter(row => row.includes("Dishes"))
            .map(row => row.split(" ")[0])
            .join()
        // after he left
        at.ended = inChores(
            "BOB",
            organizationPartyId =>
                service("mantle.party.HouseholdServices.end#Member", {
                    organizationPartyId,
                    householdMemberId: at.lee,
                    endReason: "Moved away"
                }) && ""
        ).error
        at.left = then("LEE", refused)
    },
    then() {
        at.seen.BOB == "application/pdf,SAM Jones: Dishes,SAM Jones: Mop,Water the plants,Each day shows whose turn"
        at.seen.LEE == at.seen.BOB
        at.seen.GUS == "application/pdf,Water the plants,Each day shows whose turn"
        at.outside == "false,"
        at.saves == ["PERMISSION_DENIED", "starts on Monday, Saturday or Sunday"]
        at.sunday.days == "Sun Jan 3,Mon Jan 4,Tue Jan 5,Wed Jan 6,Thu Jan 7,Fri Jan 8,Sat Jan 9,Any time"
        at.sunday.list.startsWith("This week, from Sunday to Saturday.") == true
        at.sunday.paper == "size:letter"
        at.turns == ["BOB........", "GUS........", "SAM...xxxx.", "Anyone........"]
        at.turnsNext == "CAROL"
        at.ended == undefined
        at.left == "false,"
    }
})

feature("how long a turn lasts is asked in the form and said in words, and a chore with no date has no week", {
    when() {
        const save = more =>
            inChores("BOB", householdPartyId => {
                ec.message.clearAll()
                const choreId = words.save({
                    ...words.formOf(null, householdPartyId).values,
                    who: "turns",
                    turnPartyIds: [id("SAM"), id("CAROL")],
                    ...more
                })
                const error = ec.message.getErrorsString().trim()
                ec.message.clearErrors()
                return choreId ? words.choreOf(choreId) : error
            })
        const days = {scheduleEnumId: "ChsDays", repeat: "day"}
        const month = save({choreName: "Filters", ...days, turnPeriodEnumId: "ChtMonth"})
        const again = inChores("BOB", householdPartyId => {
            words.save({...words.formOf(words.choreOf(month.choreId), householdPartyId).values, choreName: "Filters and vents"})
            return words.choreOf(month.choreId).turnPeriodEnumId
        })
        return {
            said: [
                month,
                save({choreName: "Towels", ...days, turnPeriodEnumId: "ChtWeek"}),
                save({choreName: "Ice", turnPeriodEnumId: "ChtTime"})
            ].map(words.whoText),
            again,
            undated: save({choreName: "Freezer", turnPeriodEnumId: "ChtWeek"})
        }
    },
    then(it) {
        it ==
            {
                said: [
                    "SAM Jones and CAROL Jones take turns, a month each",
                    "SAM Jones and CAROL Jones take turns, a week each",
                    "SAM Jones and CAROL Jones take turns"
                ],
                again: "ChtMonth",
                undated:
                    "A chore with no date is of no week and no month: say when it comes round, or let the turn change each time"
            }
    }
})
