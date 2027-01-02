// The layers that apps compute for a calendar (Mantle's work/CalendarLayers.js, mantle.work.CalendarDavServices define#ProjectionOwner; plan/impl-projects.md
// HK-CALENDAR), with made-up ones: of HOME, of Chores, whose owner is that of an app to come (test/service), and of a business. Bob is in the Jones and the
// Lake household, until he leaves that one, and works in BOSS, Carol has Chores off, Sam is a child, Gus a guest, Ned is in no household and has Chores by hand, and Ola has nothing.
// Run: ./moq test mr-home --spec HomeCalendarLayers
const kit = ec.resource.script("component://mr-home/test/HomeSpecLib.js").lib({prefix: "HYL", call, login, signedInAgo})
const {id, make, system, organization, person, joins, memberId, change, rows, doing, PASSWORD} = kit
const {walk} = ec.resource.script("component://mr-home/test/HomeWalkLib.js")
const Access = () => ec.resource.script("component://mr-mantle/service/mantle/Access.js")
const [JONES, LAKE] = [id("JONES"), id("LAKE")]
const {phone: newPhone, visit} = walk({...kit, login, logout, call, home: JONES})
// a phone of theirs, set up once on HOME's page of them
const phones = {}
const phone = name => (phones[name] ??= newPhone(name, "HomeCommons/Settings/Sync"))
const PROJECTION = "mantle.work.calendar.CalendarProjection"
const CALENDAR = "ironstone.commons.CalendarServices."
const DAV = "mantle.work.CalendarDavServices."
const OWNER = "ironstone.hometest.HomeTestServices."
const LAYERS = {
    HYL_HOME: {appKey: "Chores", ownerServiceName: OWNER + "get#LayerEvents"},
    HYL_WORK: {shownAtFirst: "Y", ownerServiceName: OWNER + "get#ManyEvents"}
}
// A service as one of them: on a page of a household (null for HOME with none) or, with none given, as a business's page or a phone asks it
const ask = (name, home, service, parameters = {}) =>
    doing(
        name,
        () => {
            if (home !== undefined && !Access().enterHousehold(home)) throw new Error(name + " is not in " + home)
            return ec.service.sync().name(service).parameters(parameters).call()
        },
        0,
        "HomeCommons"
    )
const made = (list, field) =>
    Array.from(list || [], row => row[field])
        .filter(text => /hyl/i.test(text))
        .sort()
        .join()
const shownIn = (name, home) =>
    Array.from(ask(name, home, CALENDAR + "get#CalendarSetup", {ensureDefault: false}).projectionList || [])
        .filter(layer => layer.projectionId in LAYERS)
        .map(layer => layer.projectionId + (layer.shown ? " on" : " off"))
        .join()
const turn = (name, home, parameters) => ask(name, home, CALENDAR + "save#CalendarRailState", parameters)
const pageOf = (name, home, start = "2030-04-28", end = "2030-05-04") =>
    ask(name, home, CALENDAR + "get#CalendarEvents", {start, end, projectionIds: "HYL_HOME,HYL_WORK"})
const eventsIn = (name, home) => pageOf(name, home).eventList
const titles = list =>
    Array.from(list || [], row => row.title)
        .sort()
        .join(" | ")
const collections = (name, home) => made(ask(name, home, DAV + "get#DavCollections").collectionList, "collectionId")
const onPhone = (name, more = {}, home) => ask(name, home, DAV + "get#DavObjects", {collectionId: "projected-HYL_HOME", ...more})
const uids = (name, more, home) => made(onPhone(name, more, home).objectList, "name")
// Which household, if any, the owner of HOME's layer fails in for Bob: an id, "database " and an id, "all", or none
const failing = preferenceValue =>
    system(() => call("store#moqui.security.UserPreference", {userId: id("BOB"), preferenceKey: "HYL_FAILS", preferenceValue}))
const admitted = (name, home, collectionId, more = {}) =>
    ask(name, home, DAV + "get#ProjectionObjects", {collectionId, checkOnly: true, ...more}).admitted

spec({
    stepwise: true,
    setupSpec() {
        system(() => {
            for (const name of ["JONES", "LAKE", "SMITH"]) organization(name, true)
            for (const name of ["BOB", "CAROL", "SAM", "GUS", "NED", "OLA"]) person(name, true)
            joins("BOB", "JONES", "Member", "ORGANIZER")
            joins("BOB", "LAKE", "Member", "MEMBER")
            joins("CAROL", "JONES", "Member", "MEMBER")
            joins("SAM", "JONES", "Child", "CHILD")
            joins("GUS", "JONES", "Guest", "GUEST")
            make("moqui.security.UserGroupMember", {userGroupId: "BOSS_USERS", userId: id("BOB"), fromDate: 0})
            make("moqui.security.UserGroupMember", {userGroupId: "HOME_COMMONS", userId: id("NED"), fromDate: 0})
            make("moqui.security.UserGroupMember", {userGroupId: "HOME_CHORES", userId: id("NED"), fromDate: 0})
            make("moqui.security.UserGroupMember", {userGroupId: "HOME_COMMONS", userId: id("OLA"), fromDate: 0})
            const apps = name =>
                rows("mantle.party.HouseholdMemberApp", {householdMemberId: memberId(name, "JONES"), appKey: "Chores"})
            for (const {householdMemberAppId} of apps("CAROL"))
                change("mantle.party.HouseholdMemberApp", {householdMemberAppId, thruDate: new Date(Date.now() - 1000)})
            // off for her in her household, whatever group somebody gives her by hand
            make("moqui.security.UserGroupMember", {userGroupId: "HOME_CHORES", userId: id("CAROL"), fromDate: 0})
            if (!apps("GUS").length)
                make("mantle.party.HouseholdMemberApp", {
                    householdMemberId: memberId("GUS", "JONES"),
                    appKey: "Chores",
                    fromDate: 0
                })
            for (const [calendarProjectionId, values] of Object.entries(LAYERS))
                make(PROJECTION, {calendarProjectionId, title: calendarProjectionId, sequenceNum: 90, ...values})
        })
    },
    cleanupSpec() {
        system(() => {
            for (const calendarProjectionId of Object.keys(LAYERS)) call("delete#" + PROJECTION, {calendarProjectionId})
        })
    }
})

feature("home lists the layers of its apps and work the others; what is turned on or off in one changes nothing in the other", {
    when() {
        const both = () => [shownIn("BOB", JONES), shownIn("BOB")].join()
        const first = [both(), collections("BOB")]
        // a page at home turns on its own, and can neither turn on nor off one of work's
        turn("BOB", JONES, {shownProjectionId: "HYL_HOME"})
        turn("BOB", JONES, {hiddenProjectionId: "HYL_WORK"})
        const on = [both(), collections("BOB"), collections("BOB", JONES)]
        turn("BOB", undefined, {hiddenProjectionId: "HYL_WORK"})
        turn("BOB", undefined, {hiddenProjectionId: "HYL_HOME"})
        const off = [both(), collections("BOB")]
        // one that shows at first from now on stays as the person left it
        system(() => change(PROJECTION, {calendarProjectionId: "HYL_HOME", shownAtFirst: "Y"}))
        turn("BOB", JONES, {hiddenProjectionId: "HYL_HOME"})
        const left = [both(), shownIn("SAM", JONES), collections("BOB"), onPhone("BOB").error]
        turn("BOB", JONES, {shownProjectionId: "HYL_HOME"})
        return {first, on, off, left}
    },
    then({first, on, off, left}) {
        first == ["HYL_HOME off,HYL_WORK on", "projected-HYL_WORK"]
        on == ["HYL_HOME on,HYL_WORK on", "projected-HYL_HOME,projected-HYL_WORK", "projected-HYL_HOME,projected-HYL_WORK"]
        off == ["HYL_HOME on,HYL_WORK off", "projected-HYL_HOME"]
        left == ["HYL_HOME off,HYL_WORK off", "HYL_HOME on", "", "Calendar projected-HYL_HOME not found"]
    }
})

feature("a page of a household has that household's and what belongs to none, and a household is no other's to ask for", {
    when() {
        const refused = householdPartyId => admitted("BOB", JONES, "projected-HYL_HOME", {householdPartyId})
        return {
            jones: titles(eventsIn("BOB", JONES)),
            lake: titles(eventsIn("BOB", LAKE)),
            none: titles(eventsIn("BOB", null)),
            work: made(eventsIn("BOB"), "key"),
            link: Array.from(eventsIn("BOB", JONES)).find(event => event.key.endsWith("JONES")),
            asked: [JONES, LAKE, id("SMITH")].map(refused),
            outside: admitted("BOB", undefined, "projected-HYL_HOME", {householdPartyId: JONES}),
            business: admitted("BOB", JONES, "projected-HYL_WORK")
        }
    },
    then({jones, lake, none, work, link, asked, outside, business}) {
        jones == "HYL_JONES in HYL_JONES: arranges | In each of them | Own in null"
        lake == "HYL_LAKE in HYL_LAKE: arranges | In each of them | Own in null"
        none == "Own in null"
        work == ""
        link.start == "2030-05-01"
        link.end == "2030-05-02"
        link.canEdit == false
        link.url ==
            "/qapps/Household/People/MemberDetail?householdPartyId=HYL_JONES&householdMemberId=" + memberId("BOB", "JONES")
        asked == [true, false, false]
        outside == false
        business == false
    }
})

feature(
    "a phone has each household of the person and once what belongs to none; who has the app off, or is in none, has what is theirs",
    {
        when() {
            const pages = name => titles(eventsIn(name, name === "NED" || name === "OLA" ? null : JONES))
            return {
                bob: uids("BOB"),
                carol: [pages("CAROL"), collections("CAROL"), onPhone("CAROL").error],
                sam: [pages("SAM"), uids("SAM")],
                gus: [pages("GUS"), uids("GUS")],
                ned: [pages("NED"), uids("NED")],
                ola: [pages("OLA"), collections("OLA"), onPhone("OLA").error]
            }
        },
        then({bob, carol, sam, gus, ned, ola}) {
            bob == "hyl-HYL_JONES.ics,hyl-HYL_LAKE.ics,hyl-both.ics,hyl-own-HYL_BOB.ics"
            carol == ["", "projected-HYL_WORK", "Calendar projected-HYL_HOME not found"]
            sam ==
                [
                    "HYL_JONES in HYL_JONES: does | In each of them | Own in null",
                    "hyl-HYL_JONES.ics,hyl-both.ics,hyl-own-HYL_SAM.ics"
                ]
            gus ==
                [
                    "HYL_JONES in HYL_JONES: does | In each of them | Own in null",
                    "hyl-HYL_JONES.ics,hyl-both.ics,hyl-own-HYL_GUS.ics"
                ]
            ned == ["Own in null", "hyl-own-HYL_NED.ics"]
            ola == ["", "projected-HYL_WORK", "Calendar projected-HYL_HOME not found"]
        }
    }
)

feature(
    "with no dates an owner answers from 90 days back to a year ahead, and of too many events the 1,000 nearest to now are kept",
    {
        when() {
            const day = days => new Date(Number(ec.user.nowTimestamp) + days * 86400000).toISOString().slice(0, 10)
            const many = ask("BOB", undefined, DAV + "get#ProjectionObjects", {collectionId: "projected-HYL_WORK"}).objectList
            const names = new Set(Array.from(many, object => object.uid))
            const own = ask("SAM", JONES, DAV + "get#ProjectionObjects", {
                collectionId: "projected-HYL_HOME",
                householdPartyId: JONES
            })
            return {
                window: Array.from(own.objectList)[0].event.lastModified,
                expected: [-91, -90, -89].flatMap(from => [364, 365, 366].map(thru => day(from) + day(thru))),
                size: names.size,
                farthest: [names.has("hyl-0"), names.has("hyl-1")],
                nearest: [names.has("hyl-2"), names.has("hyl-1001")]
            }
        },
        then({window, expected, size, farthest, nearest}) {
            expected.includes(window) == true
            size == 1000
            farthest == [false, false]
            nearest == [true, true]
        }
    }
)

feature("for a phone of somebody in two households each event says whose it is, and one of both or of none does not", {
    when() {
        const bob = phone("BOB")
        return {
            bob: bob.entries("projected-HYL_HOME"),
            sam: phone("SAM").entries("projected-HYL_HOME"),
            page: titles(eventsIn("BOB", LAKE))
        }
    },
    then({bob, sam, page}) {
        bob ==
            "HYL_JONES in HYL_JONES: arranges (JONES HYL),HYL_LAKE in HYL_LAKE: arranges (LAKE HYL),In each of them,Own in null"
        sam == "HYL_JONES in HYL_JONES: does,In each of them,Own in null"
        page == "HYL_LAKE in HYL_LAKE: arranges | In each of them | Own in null"
    }
})

feature(
    "when a household cannot be read a phone is refused that calendar alone and keeps what it has, and a page shows the rest and says so",
    {
        when() {
            const bob = phone("BOB")
            const sees = () => {
                const list = Array.from(ask("BOB", undefined, DAV + "get#DavCollections").collectionList)
                const {eventList, failedSources} = pageOf("BOB", LAKE)
                return [
                    bob.entries("projected-HYL_HOME"),
                    list
                        .filter(({collectionId}) => /HYL/.test(collectionId))
                        .map(({collectionId, ctag}) => collectionId + (ctag ? " tag" : " no tag"))
                        .join(),
                    titles(eventList),
                    Array.from(failedSources).join()
                ]
            }
            turn("BOB", undefined, {shownProjectionId: "HYL_WORK"})
            const well = sees()
            failing(LAKE)
            const thrown = sees()
            const [byName, others] = [
                onPhone("BOB", {objectNameList: ["hyl-HYL_JONES.ics"]}).error,
                bob.entries("projected-HYL_WORK").split(",").length
            ]
            const jones = pageOf("BOB", JONES)
            failing("database " + LAKE)
            const database = sees()
            failing("all")
            const whole = sees()
            const setup = ask("BOB", LAKE, CALENDAR + "get#CalendarSetup", {ensureDefault: false})
            failing("")
            return {
                well,
                thrown,
                byName,
                others,
                jones: [titles(jones.eventList), Array.from(jones.failedSources).join()],
                database,
                whole,
                setup: [made(setup.projectionList, "projectionId"), Array.from(setup.failedSources).join()],
                again: sees()
            }
        },
        then({well, thrown, byName, others, jones, database, whole, setup, again}) {
            well[0].includes("LAKE HYL") == true
            well[1] == "projected-HYL_HOME tag,projected-HYL_WORK tag"
            well[3] == ""
            thrown == ["409", "projected-HYL_HOME no tag,projected-HYL_WORK tag", "Own in null", "HYL_HOME"]
            byName == "This calendar could not be read just now: try again later"
            others == 1000
            jones == ["HYL_JONES in HYL_JONES: arranges | In each of them | Own in null", ""]
            database == thrown
            whole == ["409", "projected-HYL_HOME no tag,projected-HYL_WORK tag", "", "HYL_HOME"]
            setup == ["", "HYL_HOME"]
            again == well
        }
    }
)

feature("a phone that asks for older days is listed only what it also finds by name, and a page of a household asks as a phone", {
    when() {
        const start = Number(ec.user.nowTimestamp) - 200 * 86400000
        return {
            back: uids("BOB", {start}),
            named: uids("BOB", {objectNameList: ["hyl-old-HYL_JONES.ics", "hyl-HYL_LAKE.ics"]}),
            later: uids("BOB", {start: Date.UTC(2031, 0, 1)}),
            atHome: uids("BOB", {}, JONES),
            page: titles(
                Array.from(
                    ask("BOB", JONES, DAV + "get#ProjectionObjects", {
                        collectionId: "projected-HYL_HOME",
                        householdPartyId: JONES,
                        start
                    }).objectList,
                    ({event}) => ({title: event.summary})
                )
            )
        }
    },
    then({back, named, later, atHome, page}) {
        back == "hyl-HYL_JONES.ics,hyl-HYL_LAKE.ics,hyl-both.ics,hyl-own-HYL_BOB.ics"
        named == "hyl-HYL_LAKE.ics"
        later == ""
        atHome == back
        page.includes("Long ago") == true
    }
})

feature("an owner that answers for another app than its layer's row names fails, and the log says why", {
    when() {
        const app = appKey => system(() => change(PROJECTION, {calendarProjectionId: "HYL_HOME", appKey}))
        app("Kitchen")
        const {admitted, failed} = ask("BOB", JONES, DAV + "get#ProjectionObjects", {
            collectionId: "projected-HYL_HOME",
            checkOnly: true
        })
        const refused = phone("BOB").entries("projected-HYL_HOME")
        app("Chores")
        return {admitted, failed, refused}
    },
    then({admitted, failed, refused}) {
        admitted == false
        failed == true
        refused == "409"
    }
})

feature("of what is turned on and off at one moment nothing is lost", {
    when() {
        const ids = Array.from({length: 6}, (none, index) => "HYL_MOMENT" + index)
        system(() => {
            for (const calendarProjectionId of ids)
                make(PROJECTION, {
                    calendarProjectionId,
                    title: calendarProjectionId,
                    shownAtFirst: "Y",
                    ownerServiceName: OWNER + "get#ManyEvents"
                })
        })
        const saved = on => {
            parallel(
                ids.length,
                (threadNum, {ids, on, userId, password, service}) => {
                    const state = ec.cache.getCache("home.spec.calendarLayers")
                    login(userId, password)
                    ec.artifactExecution.disableAuthz()
                    state.put(on + userId + threadNum, "here")
                    for (let i = 0; i < 400 && !ids.every((none, index) => state.get(on + userId + index)); i++) sleep(5)
                    ec.service
                        .sync()
                        .name(service)
                        .parameters({[on ? "shownProjectionId" : "hiddenProjectionId"]: ids[threadNum]})
                        .call()
                },
                {ids, on, userId: id("BOB"), password: PASSWORD, service: CALENDAR + "save#CalendarRailState"},
                {transaction: false}
            )
            const {projectionList} = ask("BOB", undefined, CALENDAR + "get#CalendarSetup", {ensureDefault: false})
            return Array.from(projectionList).filter(layer => ids.includes(layer.projectionId) && layer.shown).length
        }
        const out = {off: saved(false), on: saved(true)}
        system(() => {
            for (const calendarProjectionId of ids) call("delete#" + PROJECTION, {calendarProjectionId})
        })
        return out
    },
    then({off, on}) {
        off == 0
        on == 6
    }
})

feature("on a day when the clocks change the calendar has the whole of that day and nothing of the next", {
    when() {
        system(() => change("moqui.security.UserAccount", {userId: id("BOB"), timeZone: "America/Chicago"}))
        const on = day =>
            Array.from(pageOf("BOB", JONES, day, day).eventList, event => [event.title, event.start, event.end].join(" ")).join()
        return {spring: on("2030-03-10"), afterSpring: on("2030-03-11"), autumn: on("2030-11-03"), afterAutumn: on("2030-11-04")}
    },
    then({spring, afterSpring, autumn, afterAutumn}) {
        spring == "Late of 2030-03-10 to 2030-03-10 2030-03-10 23:30 2030-03-10 23:50"
        afterSpring == ""
        autumn == "Late of 2030-11-03 to 2030-11-03 2030-11-03 23:30 2030-11-03 23:50"
        afterAutumn == ""
    }
})

feature("Sync says in which calendar the layers of home and those of work are turned on", {
    when() {
        const says = (path, home) =>
            visit(
                "BOB",
                go => {
                    const page = go.page(path)
                    return ["on in your calendar.", "on in your calendar at work.", "on in your calendar at home."]
                        .filter(text => page.includes(text))
                        .join(" ")
                },
                home
            )
        const both = [says("HomeCommons/Settings/Sync", JONES), says("Commons/Settings/Sync", null)]
        turn("BOB", undefined, {hiddenProjectionId: "HYL_WORK"})
        turn("BOB", JONES, {hiddenProjectionId: "HYL_HOME"})
        const off = [says("HomeCommons/Settings/Sync", JONES), says("Commons/Settings/Sync", null)]
        turn("BOB", JONES, {shownProjectionId: "HYL_HOME"})
        return {both, off}
    },
    then({both, off}) {
        both == ["on in your calendar. on in your calendar at work.", "on in your calendar. on in your calendar at home."]
        off == ["on in your calendar.", "on in your calendar."]
    }
})

feature("who leaves a household has nothing of it on the phone, and what is of the other goes by its name alone", {
    when() {
        const bob = phone("BOB")
        const left = ask("BOB", LAKE, "ironstone.home.PeopleServices.leave#Household", {householdPartyId: LAKE, answers: {}})
        return {error: left.error || "", entries: bob.entries("projected-HYL_HOME"), page: eventsIn("BOB", LAKE)}
    },
    then({error, entries, page}) {
        error == ""
        entries == "HYL_JONES in HYL_JONES: arranges,In each of them,Own in null"
        page == null
    }
})
