import Router from "@koa/router";
import read from "../../helpers/read.mts";
import { createSVGWindow } from 'svgdom'
import { SVG, registerWindow } from '@svgdotjs/svg.js'

import '@svgdotjs/svg.panzoom.js'
import '@svgdotjs/svg.filter.js'
import { G } from "@svgdotjs/svg.js";
import { parse, structure, validateSyllable } from "./structure.mts";
import { Element } from "@svgdotjs/svg.js";
import { Svg } from "@svgdotjs/svg.js";
import { Character, Consonant, Dan, Fale, FaleOptions, Moja } from "./fale.ts";
import Defaults from './defaults.json' with {type: 'json'}
import sharp from "sharp";
import { Word, Napa } from "./napa.mts";
import { Canvas } from "skia-canvas"

const window = createSVGWindow()
const document = window.document

registerWindow(window, document)
const fale = read(import.meta.dirname + "/svg/fale.svg")
    .replaceAll("stroke:#000000;", "")
    .replaceAll("stroke-width:1;", "")
    .replaceAll("stroke-linecap:round;", "")
    .replaceAll("stroke-linejoin:round", "")
const canvas = SVG().group()
Character.glyphs = canvas.svg(fale)
type Sometimes = boolean | "sometimes"
interface Body {
    syllables: string[],
    options: {
        spacing: number,
        stroke?: string,
        opens?: Sometimes,
        vowels?: Sometimes,
        crisp?: boolean,
        bang?: boolean,
        alts?: Record<string, string>,
        jitter?: {
            baseFrequency: number
            numOctaves: number
            seed: number
            scale: number
        },
        girth?: number;
        height?: number;
        format?: "svg" | "png"
    }
}
class Line implements Iterator<number | null> {
    private at = 0
    private _done: boolean = false
    get done() { return this._done }

    constructor(private y = 0, private spacing: number = 2, private margin: number = Infinity) {
    }
    public readonly words: Character[] = []
    get height() {
        return this.words.map(word => word.character.bbox().height).reduce((max, current) => {
            return current > max ? current : max;
        })
    }
    align(num: number) {
        for (const word of this.words) {
            word.character.y(this.y + (this.height - word.character.bbox().height))
            
        }
    }
    next(character: Character): IteratorResult<number | null> {
        if (this.done) return { value: null, done: true }
        if (this.at > this.margin) {
            this._done = true
            return { value: null, done: true }
        }
        this.words.unshift(character)
        this.align(7)

        this.at = character.character.bbox().x2 + this.spacing
        return { value: this.at, done: false }
    }
}
class Text implements Iterator<[number, number]> {
    public currentLine!: Line
    constructor(private svg: Svg, private options: {
        stroke?: string
        girth?: number
        margin?: number,
        spacing?: number
    }) {
        this.group = this.svg.group().stroke({
            color: options.stroke ?? "#fff",
            width: options.girth ?? 1,
            linecap: "round",
            linejoin: "round"
        })
        this.newLine()
    }
    dan = (num: `${number}`) => {
        return new Dan(this.group, num)
    }
    fale = (syllable: string, options?: FaleOptions) => {
        return new Fale(this.group, syllable, options)
    }
    moja = (moja: string) => {
        return new Moja(this.group, moja)
    }
    newLine = () => {
        if (this.currentLine) this._y += this.currentLine.height + 2
        this._x = 0
        this.currentLine = new Line(this._y, (this.options.girth ?? 1) + (this.options.spacing ?? 0.5))
    }
    next(character: Character): IteratorResult<[number, number]> {
        if (!this.currentLine || this.currentLine.done) this.newLine()
        let extraSpace = 0
        if (character instanceof Fale
            && character.diacritics[0]
            && !(character.attributes.has("inflector") && character.attributes.has("closed")) 
            && this.currentLine.words.length > 0) {
            //extraSpace = this.options.girth ?? 1
        }
        if (character instanceof Fale && character.onset?.glyph && this.currentLine.words[0] instanceof Fale && (this.currentLine.words[0].onset?.glyph || this.currentLine.words[0].coda?.glyph)) {
            const thisGlyph = character.onset.glyph
            let lastGlyphData
            let isCoda: boolean = false
            if (this.currentLine.words[0].codaAlt?.glyph)
                (lastGlyphData = this.currentLine.words[0].codaAlt) && (isCoda = true)
            else lastGlyphData = this.currentLine.words[0].onsetAlt
            if (lastGlyphData && lastGlyphData.spacing && !this.currentLine.words[0].diacritics[1])
                extraSpace = lastGlyphData.spacing[thisGlyph as Consonant]?.[isCoda ? 1 : 0] ?? 0
        }
        if (character instanceof Moja) {
            const moja = character as Moja
            extraSpace = (this.options.girth ?? 1) * (Moja.data[moja.name]?.spacing[0] ?? 0)
        }
        if (this.currentLine.words[0] instanceof Moja) {
            const moja = this.currentLine.words[0] as Moja
            extraSpace = (this.options.girth ?? 1) * (Moja.data[moja.name]?.spacing[1] ?? 0)
        }
        console.log(this.currentLine.words.length)
        character.character.move(this._x + extraSpace, this._y)
        const result = this.currentLine.next(character)


        this._x = result.value

        return { value: this.cursor, done: false }
    }
    public readonly group: G
    private _x: number = 0
    private _y: number = 0
    get cursor(): [number, number] { return [this._x, this._y] }
}

const setGrab = (to: Element) => (glyph: string) => canvas.find("#" + glyph)[0]?.clone().untransform().move(0, 0).addTo(to) ?? null
// const hook = (consonants: [Element?, Element?]) => {
//     const [opener = "", closer] = consonants
//     const data = [glyphs.consonants.get(opener)]
//     const { hook, extend } = data
//     const hookY = (hook === "top" ) ? "top" : "bottom"
// }


const router = new Router()
    .prefix('/fale')
    .get('/', async (ctx, next) => {
        const content = SVG()
        const text = new Text(content, {
            girth: 0.5
        })
        const { get } = ctx.query
        console.log(get)
        if (Array.isArray(get)) return;
        if (!get) {
            ctx.body = canvas.svg()
            await next();
            return;
        }
        if (get.length === 1) {
            const grab = setGrab(content)
            if (get) grab(get);
        }
        else {
            const fale = text.fale(get)
            text.next(fale)
        }
        const { x, y, width, height } = content.group().add(text.group).bbox()
        content.viewbox({ x: x - 0.5, y: y - 0.5, width: width + 1, height: height + 1 })
        content.attr("height", 100)
        content.attr("preserveAspectRatio", "xMinYMin meet")
        ctx.body = content.svg()
        ctx.set("Content-Type", "image/svg+xml")
        await next()
    })
    .post('/', async (ctx, next) => {
        const content = SVG()
        const defaults = Defaults as unknown as Required<Body["options"]>
        const { syllables, options } = ctx.request.body as Body
        const {
            spacing = defaults.spacing,
            alts = defaults.alts,
            bang = defaults.bang,
            stroke = defaults.stroke,
            girth = defaults.girth,
            opens = defaults.opens,
            format = defaults.format,
            height = defaults.height,
            jitter = null,
            vowels = defaults.vowels,
            crisp = defaults.crisp } = options ?? defaults
        const text = new Text(content, {
            girth,
            stroke,
            spacing
        })
        let stress = Infinity
        const faleOptions: FaleOptions = {
            girth,
            spacing,
            opens: opens === true || (opens === "sometimes" && syllables.length === 1),
            vowel: (vowels === "sometimes" ? undefined : vowels) ?? undefined,
            alts
        }
        if (bang) text.next(text.moja("!bang-onset"))
        let newWord = true
        for (const [index, syllable] of syllables.entries()) {
            if (syllable === "") {
                text.newLine()
                newWord = true
                stress = Infinity
                continue;
            }
            const characterClass: keyof Text = Fale.validate(syllable) ? "fale" : Moja.validate(syllable) ? "moja" : "dan"
            if (characterClass === "fale") {
                faleOptions.flip = (syllables.length > 1 && index === syllables.length - 1) || (index > stress && !syllable.includes('*') && !newWord)
                const fale = text.fale(syllable, faleOptions)
                if (fale.attributes.has("invalid")) continue;
                if (fale.attributes.has("stress") || fale.attributes.has("inflector")) stress = index
                text.next(fale)
                newWord = false
                continue;
            }
            if (characterClass === "moja") {
                text.next(text.moja(syllable))
                newWord = true
                stress = Infinity
                continue;
            }
            if (characterClass === "dan") {
                console.log(syllable)
                text.next(text.dan(syllable as `${number}`))
                continue;
            }
        }
        if (bang) text.next(text.moja("!bang"))
            
        if (jitter) content.filterWith(add => {
            const { baseFrequency = defaults.jitter.baseFrequency, numOctaves = defaults.jitter.numOctaves, seed = defaults.jitter.numOctaves, scale = defaults.jitter.scale } = jitter
            const turbulence = add.turbulence(baseFrequency, numOctaves, seed, 'noStitch', 'turbulence')
            add.displacementMap(add.$source, turbulence, scale, 'R', 'G')
            add.x("-50%")
            add.y("-50%")
            add.width("200%")
            add.height("200%")
        })
        const { x, y, width: contentWidth, height: contentHeight } = content.group().add(text.group).bbox()
        content.viewbox({ x: x - girth / 2, y: y - girth / 2, width: contentWidth + girth * 2, height: contentHeight + girth })
        content.attr("height", height)
        content.attr("preserveAspectRatio", "xMinYMin meet")
        if (crisp) content.attr("shape-rendering", "crispEdges")
        const buffer = Buffer.from(content.svg())
        const file = format === "svg" ? content.svg() : await sharp(buffer).png().toBuffer()
        ctx.body = file
        ctx.set("Content-Type", "image/" + format)
        await next()
    })
    .post('/napa', async (ctx, next) => {
        const { napa, suffix } = ctx.request.body as unknown as {napa: Napa, suffix: Napa}
        const word = new Word(napa)
        if (suffix) word.suffix(suffix)
        ctx.body = word.get("active verb")
        await next();
    })

export default router
