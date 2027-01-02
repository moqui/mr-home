// The layer Chores of a calendar (plan/design-home-auto.md §1.3; service/ironstone/home/CalendarLayerEvents.js, mr-mantle's ChoreFinds.js dueDays): who has which chore there, each on its day and by its name
// alone, and when a phone is told that one changed. What every layer does is HomeCalendarLayers. Bob organizes the Jones household, Carol is in it and organizes the Smiths', Sam and Leo are children,
// Gus is a guest, Pat is of no household, and Ada runs the server.
// Run: ./moq test mr-home --spec HomeChoreDays
const kit = ec.resource.script("component://mr-home/test/HomeSpecLib.js").lib({prefix: "HDC", call, login, signedInAgo})
const {id, rows, system, change} = kit
const {people, inAuto, day, atWork, listed, turn, offered, phone, onPhone, found, page, onPage, app, leave, service} = ec.resource
    .script("component://mr-home/test/HomeLayerFixture.js")
    .layers(kit, "HomeChores", "Chores", login)
const C = "mantle.work.ChoreServices."
const [CHORE, TIME] = ["mantle.work.chore.Chore", "mantle.work.chore.ChoreOccurrence"]
const at = {}
const inChores = (name, serviceName, parameters, home = "JONES") => {
    const out = inAuto(name, () => service(C + serviceName, parameters), home, "Chores")
    if (out.error) throw new Error(serviceName + ": " + out.error)
    return out
}
const WEEKLY = {scheduleEnumId: "ChsAfterDone", intervalQuantity: 1, intervalUomId: "TF_wk"}
// a chore of these people, in turns where they are several, or of anybody, that is due so many days from today
function add(choreName, who, days, more = {}, by = "BOB", home = "JONES") {
    const assignmentEnumId = !who.length ? "ChaAnyone" : who.length > 1 ? "ChaTurns" : "ChaOne"
    const partyIdList = who.map(name => id(name))
    const given = {choreName, assignmentEnumId, partyIdList, ...WEEKLY, firstDueDate: day(days), ...more}
    at[choreName] = inChores(by, "store#Chore", given, home).choreId
}
const choreOf = choreName => rows(CHORE, {choreId: at[choreName]})[0]
const openOf = choreName => rows(TIME, {choreId: at[choreName]}).find(row => !row.outcomeEnumId)
const press = (name, verb, choreName, more = {}) =>
    inChores(name, verb + "#ChoreOccurrence", {
        ...{workEffortId: openOf(choreName).workEffortId, expectedRevision: Number(openOf(choreName).revision)},
        ...{clientRef: ec.user.randomString(24), ...more}
    })

spec({
    stepwise: true,
    setupSpec() {
        people()
        add("Bins", ["BOB"], 2, {instructions: "The code of the gate is 4711", dueTime: "18:30", helpNote: "Not the blue one"})
        add("Dishes", ["BOB", "GUS"], 3)
        add("Lawn", [], 4)
        add("Cat & dog", ["SAM"], 2)
        add("Windows", ["CAROL"], 5)
        add("Freezer", ["BOB"], 0, {scheduleEnumId: "ChsWhenever"})
        add("Roof", ["CAROL"], 6, {}, "CAROL", "SMITH")
    }
})

feature("it is offered to who has Chores, off until they turn it on, and on a phone only then", {
    when() {
        const first = ["BOB", "GUS"].map(name => offered(name, "JONES"))
        const before = listed("BOB")
        const {error} = turn("BOB", "JONES")
        return {
            first,
            before,
            error,
            after: [offered("BOB", "JONES"), listed("BOB")],
            work: [atWork("PAT"), atWork("ADA"), offered("BOB")]
        }
    },
    then({first, before, error, after, work}) {
        first == ["off", "off"]
        before == ""
        error == undefined
        after == ["on", "Chores,true,true"]
        work == ["false,false", "false,false", "none"]
    }
})

feature(
    "each has the chores that are theirs now and those that nobody has, and nobody those of somebody else, a child's neither",
    {
        when() {
            const all = ["BOB", "CAROL", "SAM", "LEO", "GUS"]
            return {
                phones: all.map(name => onPhone(name)),
                pages: all.map(name => onPage(name, "JONES")),
                smiths: onPage("CAROL", "SMITH"),
                week: onPage("BOB", "JONES", 3, 3)
            }
        },
        then({phones, pages, smiths, week}) {
            pages == ["Bins | Dishes | Lawn", "Lawn | Windows", "Cat & dog | Lawn", "Lawn", ""]
            phones[0] == pages[0]
            phones[1] == "Lawn (JONES HDC) | Roof (SMITH HDC) | Windows (JONES HDC)"
            phones.slice(2) == pages.slice(2)
            smiths == "Roof"
            week == "Dishes"
        }
    }
)

feature(
    "an event is a whole day with a name, without the time, the people or what is written of the chore, and opens the chore",
    {
        when() {
            const {uid, title, day: first, end, more} = found("BOB", "Bins")
            const event = page("BOB", "JONES").find(each => each.title === "Bins")
            // where it is another day already, it is that of the household
            system(() => change("moqui.security.UserAccount", {userId: id("BOB"), timeZone: "Pacific/Auckland"}))
            const far = found("BOB", "Bins").day
            system(() => change("moqui.security.UserAccount", {userId: id("BOB"), timeZone: null}))
            const time = openOf("Bins").workEffortId
            return {uid, title, first, end, more, event, far, time}
        },
        then({uid, title, first, end, more, event, far, time}) {
            uid == "chore-" + time
            title == "Bins"
            first == day(2)
            end == day(3)
            more == "allDay,endDate,recordEntityName,recordId,startDate,summary,uid"
            far == first
            event.allDay == true
            event.canEdit == false
            event.url == `/qapps/Chores/ChoreDetail?householdPartyId=${id("JONES")}&choreId=${at.Bins}&workEffortId=${time}`
        }
    }
)

feature(
    "a phone reads one again when its name or its day changed, and not for the time of day, a note, a start or the days that pass",
    {
        when() {
            const now = () => {
                const {uid, etag, day} = phone("BOB").objects.find(each => each.uid === at.uid)
                return {uid, etag, day, ctag: phone("BOB").ctag}
            }
            at.uid = found("BOB", "Bins").uid
            const first = now()
            const later = phone("BOB", 20).ctag
            press("BOB", "start", "Bins")
            press("BOB", "move", "Bins", {dueDate: day(2), dueTime: "20:00"})
            inChores("BOB", "store#Chore", {
                ...{choreId: at.Bins, expectedRevision: Number(choreOf("Bins").revision), instructions: "Another code"}
            })
            const quiet = now()
            press("BOB", "move", "Bins", {dueDate: day(6)})
            const moved = now()
            return {first, later, quiet, moved}
        },
        then({first, later, quiet, moved}) {
            later == first.ctag
            quiet == first
            moved.uid == first.uid
            moved.day == day(6)
            moved.etag != first.etag
            moved.ctag != first.ctag
        }
    }
)

feature("what is late stays on its day; what is done, skipped or paused goes, and the next time is another event", {
    when() {
        const {uid, day: was} = found("BOB", "Dishes")
        system(() =>
            openOf("Lawn")
                .setAll({scheduledDate: day(-3), movedDate: null})
                .update()
        )
        const late = [found("BOB", "Lawn").day, phone("BOB", 5).objects.find(({title}) => title === "Lawn").day]
        press("BOB", "complete", "Dishes")
        // it is the turn of Gus now
        const done = [onPhone("BOB"), onPhone("GUS"), found("GUS", "Dishes").uid !== uid]
        press("BOB", "skip", "Lawn")
        const skipped = found("BOB", "Lawn").day
        inChores("BOB", "pause#Chore", {choreId: at.Lawn, expectedRevision: Number(choreOf("Lawn").revision)})
        return {was, late, done, skipped, paused: onPhone("BOB")}
    },
    then({was, late, done, skipped, paused}) {
        was == day(3)
        late == [day(-3), day(-3)]
        done == ["Bins | Lawn", "Dishes", true]
        skipped == day(7)
        paused == "Bins"
    }
})

feature("with Chores off, or after they left, somebody has none of that household's any more", {
    when() {
        app("BOB", "JONES", "SAM", false)
        const off = [offered("SAM", "JONES"), phone("SAM").error]
        const error = leave("CAROL", "JONES").error
        return {off, error, left: onPhone("CAROL")}
    },
    then({off, error, left}) {
        off == ["none", "not admitted"]
        error == undefined
        left == "Roof"
    }
})
