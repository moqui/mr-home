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
const boardOf = (name, asked = {}, limits) =>
    inAuto(name, () => {
        const {repairList, columnLabels} = board().find(asked, limits)
        return {cards: repairList.map(row => `${row.state} ${row.repairName}`).sort(), labels: Object.values(columnLabels)}
    })
const columns = (name, asked) => boardOf(name, asked).cards
// A work order as it is now, whoever is signed in, and a card as a page read now has it
const revisionOf = ({workEffortId}) => "w" + rows("mantle.work.maintenance.MaintenanceWorkOrder", {workEffortId})[0].revision
const keyOf = ids => board().keyOf({...ids, revision: revisionOf(ids)})
const stateOf = ({workEffortId}) => rows("mantle.work.effort.WorkEffort", {workEffortId})[0].statusId
// What the page is told after a card of this key was put in a column
const puts = (go, repairKey, toState) => go.post(BOARD + "/move", {repairKey, toState}).error || ""
const taken = (name, summary) => ({
    workEffortId: presses(name, "take#Repair", reported(name, summary)).workEffortId
})
const repairs = {}

spec({stepwise: true, setupSpec: setUp})

feature("a person has the cards that the list has for them, by state, with what was done lately", {
    when() {
        repairs.free = reported("CAROL", "It smells")
        repairs.hums = taken("BOB", 'It "hums" & {{x}}')
        repairs.sams = reported("SAM", "It blinks")
        presses("BOB", "take#Repair", repairs.sams, {who: "person", partyId: id("SAM")})
        presses("BOB", "finish#Repair", {requestId: reported("BOB", "It beeps").requestId}, {outcomeEnumId: "MoutNotRepaired"})
        presses("BOB", "drop#Repair", {requestId: reported("BOB", "It is blue").requestId}, {reasonEnumId: "RrWontFix"})
        const texts = ["It smells", "hums", "It blinks", "It beeps", "It is blue", "Working on it", "To do"]
        return {
            bob: columns("BOB"),
            words: columns("BOB", {words: "beeps"}),
            mine: columns("CAROL", {isMine: "Y"}),
            sam: columns("SAM"),
            // a column has its own first ones and says what it leaves out, and what was dropped takes no room of what was done
            few: boardOf("BOB", {}, {most: 1, doneMost: 1}),
            page: visit("BOB", go => has(go.page(BOARD), ...texts)),
            // another household's organizer, by its address
            smiths: visit("CAROL", go => has(go.page(BOARD), ...texts), id("SMITH"))
        }
    },
    then({bob, words, mine, sam, few, page, smiths}) {
        bob == ["done It beeps", 'toDo It "hums" & {{x}}', "toDo It blinks", "toDo It smells"]
        words == ["done It beeps"]
        mine == ["toDo It smells"]
        sam == ["toDo It blinks"]
        few.cards.map(text => text.split(" ")[0]) == ["done", "toDo"]
        few.labels == ["To do, 2 more in the list", "Working on it", "Waiting", "Done"]
        page == "It smells,hums,It blinks,It beeps,Working on it,To do"
        smiths == ""
    }
})

feature(
    "a card that is put in a column is one press of the repair's page, and goes back with the reason where that is not theirs, asks for more or came second",
    {
        when() {
            const {hums} = repairs
            const [own, carols, late] = [taken("BOB", "It drips"), taken("CAROL", "It leaks"), taken("BOB", "It knocks")]
            const reportedAt = Number(rows("mantle.request.Request", repairs.free)[0].lastUpdatedStamp)
            const free = board().keyOf({...repairs.free, revision: "r" + reportedAt})
            const key = keyOf(own)
            // one that waited before it was begun goes on to work too
            presses("BOB", "wait#ForSomething", hums, {holdReasonEnumId: "MhrParts"})
            const lateKey = keyOf(late)
            presses("CAROL", "take#Repair", late)
            // he reported it and sees how it goes, and Carol does it
            const seen = {
                workEffortId: presses("BOB", "take#Repair", reported("SAM", "It creaks"), {who: "person", partyId: id("CAROL")})
                    .workEffortId
            }
            const sams = {workEffortId: rows("mantle.request.RequestWorkEffort", repairs.sams)[0].workEffortId}
            const bob = visit("BOB", go => ({
                waits: puts(go, key, "waiting"),
                start: puts(go, key, "working"),
                free: puts(go, free, "working"),
                // the page has the key of before the first move
                again: puts(go, key, "waiting"),
                back: puts(go, key, "toDo"),
                done: puts(go, key, "done"),
                same: puts(go, key, "working"),
                broken: puts(go, "x", "working"),
                elsewhere: puts(go, key, "nowhere"),
                unbegun: puts(go, keyOf(hums), "working"),
                late: puts(go, lateKey, "working")
            }))
            return {
                bob,
                sam: visit("SAM", go => [
                    puts(go, keyOf(carols), "working"),
                    puts(go, free, "working"),
                    puts(go, keyOf(sams), "working"),
                    puts(go, keyOf(seen), "working"),
                    has(go.page(MOVE, own), "It drips", "Start")
                ]),
                smiths: visit("CAROL", go => puts(go, keyOf(own), "waiting"), id("SMITH")),
                states: [own, carols, sams, hums, late].map(stateOf).join()
            }
        },
        then({bob, sam, smiths, states}) {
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
                    elsewhere: "What was started does not go back to To do. It can wait for something",
                    unbegun: "",
                    late: "CAROL Jones has this now. Nothing was changed."
                }
            sam == ["That is not available", "That is not available", "", "Only who does this repair starts it", ""]
            smiths == "That is not available"
            states == "WeInProgress,WeApproved,WeInProgress,WeInProgress,WeApproved"
        }
    }
)

feature("Move has the steps that the page has for this person, and asks what it waits for and how it went", {
    when() {
        const ids = taken("BOB", "It sticks")
        const offers = ["I'll do it", "Start", "Go on", "Wait for something", "How did it go?", "nothing here that you can do"]
        return visit("BOB", go => {
            const shows = () => has(go.page(MOVE, ids), ...offers, "It sticks")
            const sent = (verb, more = {}) => {
                const {error = ""} = go.post(MOVE + "/" + verb, {...ids, expectedRevision: revisionOf(ids), ...more})
                return [has(error, "Say what it waits for", "Say how it went") || error, stateOf(ids)].join()
            }
            const first = shows()
            const wait = [sent("wait"), sent("wait", {holdReasonEnumId: "MhrParts", note: "A seal"})]
            const waitingKey = keyOf(ids)
            return {
                first,
                wait,
                waiting: shows(),
                // it goes back to where it waited from, by its card too
                back: puts(go, keyOf(ids), "toDo") + stateOf(ids),
                end: [sent("finish"), sent("finish", {outcomeEnumId: "MoutRepaired"}), puts(go, waitingKey, "waiting")]
            }
        })
    },
    then({first, wait, waiting, back, end}) {
        first == "Start,Wait for something,How did it go?,It sticks"
        wait == ["Say what it waits for,WeApproved", ",WeOnHold"]
        waiting == "Go on,How did it go?,It sticks"
        back == "WeApproved"
        end == ["Say how it went,WeApproved", ",WeClosed", "This is done already. Nothing was changed."]
    }
})
