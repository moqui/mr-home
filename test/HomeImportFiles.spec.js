// How a list of belongings is read (service/ironstone/home/BelongingImport.js linesOf, tableOf, dayOf, priceOf): what stands between the cells, quotes that are never closed, other letters, the limits, and
// days and amounts as others write them. What is done with it is in HomeBelongingImport.spec.js.
// Run: ./moq test mr-home --spec HomeImportFiles
const pages = ec.resource.script("component://mr-home/service/ironstone/home/BelongingImport.js")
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
        this.broken = said(() => pages.tableOf("Name\n" + ('"' + "x".repeat(20010) + "\n").repeat(60)))
    },
    then() {
        this.long.includes("too many rows")
        this.most == pages.MOST_ROWS
        this.wide.includes("too many columns")
        this.empty.includes("under it a line for each thing")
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
