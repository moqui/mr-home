// Repairs as a board (plan/design-home-auto.md §8.5; service/ironstone/home/RepairBoard.js, screen/HomeAndAuto/Repairs/Board.xml, RepairMove.xml): which cards a person has and in which column, and a card that is moved: it does
// what the repair's page lets them do and no more, asks for what that asks, and goes back with the reason where it is refused. Bob organizes the Jones household, Carol is a member, Sam a child who may do repairs, Gus a guest, and
// Carol organizes the Smiths too. Run: ./moq test mr-home --spec HomeRepairBoard
const kit = ec.resource.script("component://mr-home/test/HomeSpecLib.js").lib({prefix: "HJR", call, login, signedInAgo})
const {id, rows} = kit
const {walk, has} = ec.resource.script("component://mr-home/test/HomeWalkLib.js")
const {visit} = walk({...kit, login, logout, call, home: id("JONES")})
const {at, inAuto, reported, pageOf, presses, setUp} = ec.resource
    .script("component://mr-home/test/HomeRepairFixture.js")
    .repairing(kit)
const board = () => ec.resource.script("component://mr-home/service/ironstone/home/RepairBoard.js")
const BOARD = "HomeAndAuto/Repairs/Board"
const MOVE = "HomeAndAuto/Repairs/RepairMove"
const cardsOf = (name, asked = {}) => inAuto(name, () => ({list: board().find(asked).repairList})).list
const cardOf = (name, repairName) => cardsOf(name).find(row => row.repairName === repairName)
const columns = (name, asked) =>
    cardsOf(name, asked)
        .map(row => `${row.state} ${row.repairName}`)
        .sort()
// What the page is told after a card of this key was put in a column, and how the repair is then
const puts = (go, repairKey, toState) => {
    const {error = ""} = go.post(BOARD + "/move", {repairKey, toState})
    return error
}
const stateOf = repairName => cardOf("BOB", repairName)?.state
const taken = (name, summary) => {
    presses(name, "take#Repair", reported(name, summary))
    return cardOf(name, summary).repairKey
}

spec({setupSpec: setUp})

feature("a person has the cards that the list has for them, by state, with what was done lately", {
    when() {
        reported("CAROL", "It smells")
        taken("CAROL", 'It "hums" & {{x}}')
        presses("BOB", "take#Repair", reported("SAM", "It blinks"), {who: "person", partyId: id("SAM")})
        presses("BOB", "finish#Repair", {requestId: reported("BOB", "It beeps").requestId}, {outcomeEnumId: "MoutNotRepaired"})
        presses("BOB", "drop#Repair", {requestId: reported("BOB", "It is blue").requestId}, {reasonEnumId: "RrWontFix"})
        const texts = ["It smells", "hums", "It blinks", "It beeps", "It is blue", "Working on it", "To do"]
        const seen = name => visit(name, go => has(go.page(BOARD), ...texts))
        return {
            bob: columns("BOB"),
            words: columns("BOB", {words: "beeps"}),
            mine: columns("CAROL", {isMine: "Y"}),
            sam: columns("SAM"),
            pages: {bob: seen("BOB"), sam: seen("SAM")},
            // another household's organizer, by its address
            smiths: visit("CAROL", go => has(go.page(BOARD), ...texts), id("SMITH")),
            gus: visit("GUS", go => has(go.page(BOARD), ...texts))
        }
    },
    then({bob, words, mine, sam, pages, smiths, gus}) {
        bob == ["done It beeps", 'toDo It "hums" & {{x}}', "toDo It blinks", "toDo It smells"]
        words == ["done It beeps"]
        mine == ['toDo It "hums" & {{x}}', "toDo It smells"]
        sam == ["toDo It blinks"]
        pages.bob == "It smells,hums,It blinks,It beeps,Working on it,To do"
        pages.sam == "It blinks,Working on it,To do"
        smiths == ""
        gus == ""
    }
})

feature(
    "a card that is put in a column is one press of the repair's page, and goes back where that is not theirs or asks for more",
    {
        when() {
            const [own, free, carols] = [
                taken("BOB", "It drips"),
                cardOf("BOB", "It smells").repairKey,
                taken("CAROL", "It leaks")
            ]
            const sams = cardOf("SAM", "It blinks").repairKey
            // he reported it and sees how it goes, and Carol does it
            presses("BOB", "take#Repair", reported("SAM", "It creaks"), {who: "person", partyId: id("CAROL")})
            const seen = cardOf("SAM", "It creaks").repairKey
            const bob = visit("BOB", go => {
                const waits = puts(go, own, "waiting")
                const start = puts(go, own, "working")
                return {
                    ...{waits, start, free: puts(go, free, "working")},
                    // the page has the key of before the first move
                    again: puts(go, own, "waiting"),
                    back: puts(go, own, "toDo"),
                    done: puts(go, own, "done"),
                    same: puts(go, own, "working"),
                    broken: puts(go, "x", "working"),
                    elsewhere: puts(go, own, "nowhere")
                }
            })
            // one that waited before it was begun goes back there, or on to work
            const {ids} = cardOf("BOB", 'It "hums" & {{x}}')
            const unbegun = ["toDo", "working"].map(to => {
                presses("BOB", "wait#ForSomething", ids, {holdReasonEnumId: "MhrParts"})
                const {repairKey} = cardOf("BOB", 'It "hums" & {{x}}')
                return visit("BOB", go => puts(go, repairKey, to)) + stateOf('It "hums" & {{x}}')
            })
            return {
                bob,
                unbegun,
                sam: visit("SAM", go => [
                    puts(go, carols, "working"),
                    puts(go, free, "working"),
                    puts(go, sams, "working"),
                    puts(go, seen, "working")
                ]),
                smiths: visit("CAROL", go => puts(go, own, "waiting"), id("SMITH")),
                states: ["It drips", "It smells", "It leaks", "It blinks"].map(stateOf).join()
            }
        },
        then({bob, unbegun, sam, smiths, states}) {
            bob ==
                {
                    waits: "Say what it waits for: press Move on the card",
                    start: "",
                    free: "Nobody has this yet. Press Move on the card, then I'll do it",
                    again: "Say what it waits for: press Move on the card",
                    back: "What was started does not go back to To do. It can wait for something",
                    done: "Say how it went: press Move on the card, then Done",
                    same: "",
                    broken: "That is not available",
                    elsewhere: "What was started does not go back to To do. It can wait for something"
                }
            unbegun == ["toDo", "working"]
            sam == ["That is not available", "That is not available", "", "Only who does this repair starts it"]
            smiths == "That is not available"
            states == "working,toDo,toDo,working"
        }
    }
)

feature("a card that somebody else changed since goes back and says who, and nothing is done twice", {
    when() {
        const key = taken("BOB", "It knocks")
        const {ids} = cardOf("BOB", "It knocks")
        presses("CAROL", "take#Repair", ids)
        const late = visit("BOB", go => puts(go, key, "working"))
        const now = cardOf("CAROL", "It knocks").repairKey
        const begun = visit("CAROL", go => puts(go, now, "working"))
        presses("CAROL", "finish#Repair", ids, {outcomeEnumId: "MoutRepaired"})
        return {late, begun, over: visit("CAROL", go => puts(go, now, "waiting")), state: stateOf("It knocks")}
    },
    then(it) {
        it ==
            {
                late: "CAROL Jones has this now. Nothing was changed.",
                begun: "",
                over: "This is done already. Nothing was changed.",
                state: "done"
            }
    }
})

feature(
    "Move has the steps that the page has for this person, asks what it waits for and how it went, and leads back to the board",
    {
        when() {
            taken("BOB", "It sticks")
            const {ids} = cardOf("BOB", "It sticks")
            const revision = () => pageOf("BOB", ids).repair.revision
            const offers = [
                "I'll do it",
                "Start",
                "Go on",
                "Wait for something",
                "How did it go?",
                "nothing here that you can do"
            ]
            const shows = (name, household) => visit(name, go => has(go.page(MOVE, ids), ...offers, "It sticks"), household)
            const first = {bob: shows("BOB"), sam: shows("SAM"), smiths: shows("CAROL", id("SMITH"))}
            const sent = (verb, more = {}) => {
                const expectedRevision = revision()
                return visit("BOB", go => go.post(MOVE + "/" + verb, {...ids, expectedRevision, ...more}).error || "")
            }
            const wait = [sent("wait"), sent("wait", {holdReasonEnumId: "MhrParts", note: "A seal"})]
            const waiting = [stateOf("It sticks"), cardOf("BOB", "It sticks").stoodText.split(" · ")[1], shows("BOB")]
            const on = [sent("goOn"), stateOf("It sticks")]
            const end = [sent("finish"), sent("finish", {outcomeEnumId: "MoutRepaired"}), stateOf("It sticks")]
            return {...first, wait: has(wait[0], "Say what it waits for") + wait[1], waiting, on, end}
        },
        then({bob, sam, smiths, wait, waiting, on, end}) {
            bob == "Start,Wait for something,How did it go?,It sticks"
            sam == ""
            smiths == ""
            wait == "Say what it waits for"
            waiting == ["waiting", "Waits for a part", "Go on,How did it go?,It sticks"]
            on == ["", "toDo"]
            end[0].includes("Say how it went") == true
            end.slice(1) == ["", "done"]
        }
    }
)
