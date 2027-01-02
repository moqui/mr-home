// How a list of belongings is read (service/ironstone/home/BelongingImportFile.js): what stands between the cells, quotes that are never closed, other letters, the limits, and
// days and amounts as others write them. What is done with it is in HomeBelongingImport.spec.js.
// Run: ./moq test mr-home --spec HomeImportFiles
const pages = ec.resource.script("component://mr-home/service/ironstone/home/BelongingImportFile.js")
const cellsOf = source =>
    pages
        .linesOf(source)
        .lines.map(({rowNumber, cells}) => rowNumber + ":" + cells.join("~"))
        .join("|")
const said = body => {
    body()
    const words = ec.message.getErrorsString()
    ec.message.clearErrors()
    return words
}

feature("cells are found whatever stands between them, and a quote that is never closed takes no other line with it", {
    when() {
        this.found = [
            "Name,Place\r\nSaw,Garage\r\n",
            "Name;Price\nSaw;1,50\n",
            "Name\tPlace\nSaw\tGarage",
            "sep=;\r\nName;Place\r\nSaw;Garage",
            'Name,Notes\n"Saw, small","two\nlines ""here"""\n\nAxe,',
            'Name,Notes\nScreen 24",wide\n"Broken,one\nAxe,sharp'
        ].map(cellsOf)
    },
    then() {
        this.found[0] == "1:Name~Place|2:Saw~Garage"
        this.found[1] == "1:Name~Price|2:Saw~1,50"
        this.found[2] == "1:Name~Place|2:Saw~Garage"
        this.found[3] == "2:Name~Place|3:Saw~Garage"
        this.found[4] == '1:Name~Notes|2:Saw, small~two\nlines "here"|4:Axe~'
        this.found[5] == '1:Name~Notes|2:Screen 24"~wide|3:"Broken~one|4:Axe~sharp'
    }
})

feature("a file that is too long, too wide or has no rows is refused in words", {
    when() {
        this.long = said(() => pages.tableOf("Name\n" + "x\n".repeat(pages.MOST_ROWS + 1)))
        this.most = pages.tableOf("Name\n" + "x\n".repeat(pages.MOST_ROWS)).rowList.length
        this.wide = said(() => pages.tableOf("a,".repeat(200) + "\nx"))
        this.empty = said(() => pages.tableOf("Name,Place\n\n"))
        // all in one cell, in quotes and with quotes in it
        const began = Date.now()
        this.huge = said(() => pages.tableOf('Name,Notes\nSaw,x\nAxe,"' + 'a ""b'.repeat(400000) + '"'))
        this.hugeWord = said(() => pages.tableOf("Name,Notes\nSaw,x\nAxe," + "a".repeat(2000000)))
        this.took = Date.now() - began
        this.broken = said(() => pages.tableOf("Name\n" + ('"x\n' + ("y".repeat(11000) + "\n").repeat(2)).repeat(60)))
    },
    then() {
        this.long.includes("too many rows")
        this.most == pages.MOST_ROWS
        this.wide.includes("too many columns")
        this.empty.includes("under it a line for each thing")
        this.hugeWord.includes("Row 3 has a cell with more than 20000 letters")
        this.huge != ""
        this.took < 2000
        this.broken.includes("quotes are not closed")
    }
})

feature("days and amounts are read as the file writes them, and what is not clear is none", {
    when() {
        const price = (words, decimal = ".", uomId = "USD") => {
            const found = pages.priceOf(words, decimal, uomId)
            return found ? found.amount + " " + found.uomId : null
        }
        this.days = ["2024-3-5", "2024-03-05 10:11:12", "5.3.2024", "05/03/24", "31/02/2024", "March 5"].map(words =>
            pages.dayOf(words, "dmy")
        )
        this.american = pages.dayOf("3/5/2024", "mdy")
        this.prices = [
            price("$1,234.50"),
            price("1.234,50", ","),
            price("1.234,50 €", ",", "EUR"),
            price("12 CHF"),
            price("€12"),
            price("1,2,3"),
            price("about 5")
        ]
    },
    then() {
        this.days.map(String).join() == "2024-03-05,2024-03-05,2024-03-05,2024-03-05,null,null"
        this.american == "2024-03-05"
        this.prices.map(String).join() == "1234.50 USD,1234.50 USD,1234.50 EUR,12 CHF,null,null,null"
    }
})

feature("names are one without case, signs and the accents of Latin letters, and a mark that makes another letter counts", {
    when() {
        this.same = [
            ["Café-Table", "cafe table"],
            ["Ｇａｒａｇｅ", "garage"],
            ["Łódź", "łodz"]
        ].map(([one, two]) => pages.key(one) === pages.key(two))
        this.other = [
            ["カラス", "ガラス"],
            ["कमरी", "कमरा"],
            ["й", "и"],
            ["ハハ", "パパ"]
        ].map(([one, two]) => pages.key(one) === pages.key(two))
    },
    then() {
        this.same.join() == "true,true,true"
        this.other.join() == "false,false,false,false"
    }
})
