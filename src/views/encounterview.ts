import { ItemView, TFile, setIcon, Modal, Notice, WorkspaceLeaf } from "obsidian";
import type ToolsFor5e from "../main";     //only for default export

import { rollD20, rollDY, rollXDY } from "../utils/rollUtils"
//import { parseArmorClass } from "../utils/encounterUtils"
import { ConditionsModal, TextInputModal, NumInputModal, ConfirmModal } from "../utils/modalUtils"

import { CharacterYAML } from "../character"
import { MyBeast, BeastUtils } from "../beast"

export const ENCOUNTER_VIEW = "tools-for-5e-encounter-pane";

// Offizielle SRD XP-Schwellenwerte pro Charakter-Stufe (Level 1 bis 20)
const XP_THRESHOLDS: Record<number, { easy: number; medium: number; hard: number; deadly: number }> = {
    1: { easy: 25, medium: 50, hard: 75, deadly: 100 },
    2: { easy: 50, medium: 100, hard: 150, deadly: 200 },
    3: { easy: 75, medium: 150, hard: 225, deadly: 400 },
    4: { easy: 125, medium: 250, hard: 375, deadly: 500 },
    5: { easy: 250, medium: 500, hard: 750, deadly: 1100 },
    6: { easy: 300, medium: 600, hard: 900, deadly: 1400 },
    7: { easy: 350, medium: 700, hard: 1050, deadly: 1700 },
    8: { easy: 450, medium: 900, hard: 1350, deadly: 2100 },
    9: { easy: 550, medium: 1100, hard: 1650, deadly: 2800 },
    10: { easy: 600, medium: 1200, hard: 1800, deadly: 2800 },
    11: { easy: 800, medium: 1600, hard: 2400, deadly: 3600 },
    12: { easy: 1000, medium: 2000, hard: 3000, deadly: 4500 },
    13: { easy: 1100, medium: 2200, hard: 3300, deadly: 5100 },
    14: { easy: 1250, medium: 2500, hard: 3750, deadly: 5700 },
    15: { easy: 1400, medium: 2800, hard: 4200, deadly: 6400 },
    16: { easy: 1600, medium: 3200, hard: 4800, deadly: 7200 },
    17: { easy: 2000, medium: 4000, hard: 6000, deadly: 8800 },
    18: { easy: 2100, medium: 4200, hard: 6300, deadly: 9500 },
    19: { easy: 2400, medium: 4800, hard: 7200, deadly: 10900 },
    20: { easy: 2800, medium: 5500, hard: 8200, deadly: 12700 }
};

const CONDITIONS = [
    "blinded", "charmed", "deafened", "exhaustion",
    "frightened", "grappled", "incapacitated", "invisible",
    "paralyzed", "petrified", "poisoned", "prone",
    "restrained", "stunned", "unconscious"
];

//for rendering only!!!
interface StandardizedStatblock {
    name: string;
    subtitle: string;
    ac: number;
    hp: {
        current: number;
        max: number;
        percentage: number;
        display: string;
    }
    attributes: Array<{ label: string; score: number; mod: number; display: string; }>;
    infoLines:  Array<{ label: string; value: string }>;
    textBlocks: Array<{ sectionTitle: string; entries: Array<{ label: string; text: string; }>}>;
}

//the following participant data is to be saved back to the frontmatter in this form
interface encounterParticipantData
{
    name: string;
    initiative: number | null;

    conditions: string[];
    attitude: "friendly" | "neutral" | "hostile";   //towards the players

    ac?: string;            //could be modified for monsters, not so important for players
    hpMax?: number;         //needed for monsters and npcs, players can track themselves
    hpCurrent?: number;     //needed for monsters and npcs, players can track themselves
    iniBonus?: number;      // for simple re-roll...?

    showImage?: boolean;
}

//this is the whole data structure of the participant array in the List
export interface EncounterParticipantYAML {
    // 1. Die zwingend erforderlichen Basis-Daten (immer im YAML vorhanden)
    ref: string;                             // Z.B. "XMM:Bandit Captain" oder "NPCs/Lirael.md"
    kind: "monster" | "npc" | "character";   // Strikte Typisierung der erlaubten Arten

    // 2. Optionale Daten (existieren erst, wenn das Encounter läuft/gespeichert wurde)
    id?: string;                             // Eindeutige ID zur Unterscheidung gleicher Monster
    name?: string;

    // Die Live-Zustandsdaten (falls das Encounter ein geladener Spielstand ist)
    participantData?: encounterParticipantData;
}


//abstract live encounter participant class full of additional data
class EncounterParticipant       //data for live encounter
{
    //static does not need to be saved back!
    readonly id: string;         //important for several monsters of the same type!!
    readonly ref: string;        //source:name for beasts and path for NPCs and Players  -->reference to the monster template or character file
    readonly kind: string;

    //temporary not to be saved:
    icon: string;
    private rawEntity: Readonly<EncounterParticipantYAML>;
    public renderStatblock: StandardizedStatblock | null = null; //for rendering the details!

    //fixed read only:
    public readonly fixedData: Readonly<MyBeast> | Readonly<CharacterYAML> | null = null; //this is a reference and its contents are Readonly!

    //only participantData needs to be saved back to the frontmatter:
    public participantData: encounterParticipantData;

    constructor( encounterFrontmatterEntity: Readonly<EncounterParticipantYAML>, private plugin: ToolsFor5e, private myEncounter: MyEncounterView )      //live instance created given the encounterFrontmatterEntity
    {
        if( !encounterFrontmatterEntity.id )
        {
            console.log( "participant ID missing!")
            this.id = "";   //or undefined?
            return;
        }

        this.kind = encounterFrontmatterEntity.kind;
        this.id = encounterFrontmatterEntity.id;
        this.ref = encounterFrontmatterEntity.ref;
        this.rawEntity = encounterFrontmatterEntity;



        let temporaryFixedData: Readonly<MyBeast> | Readonly<CharacterYAML> | null = null;

        if( this.kind === 'monster')
        {
            this.icon = "skull";
            const parts = this.ref.split(':');
            const source = parts[0] ?? "";
            const monsterName = parts[1] ?? "";

            temporaryFixedData = plugin.myBestiary.getDataItem( monsterName, source ) ?? null;
        }
        else if ( this.kind === 'character' || this.kind === 'npc' )
        {
            this.icon = this.kind === 'character' ? "user" : "user-check";
            const entityFile = plugin.app.vault.getAbstractFileByPath(this.ref);
            if (entityFile instanceof TFile)
            {
                const fileCache = plugin.app.metadataCache.getFileCache(entityFile);
                temporaryFixedData = (fileCache?.frontmatter as CharacterYAML) || null;
            }
        }
        this.fixedData = temporaryFixedData;        //strictly needs to be in main body of constructor because readonly.
        //console.log( this.fixedData );

        if( !encounterFrontmatterEntity.participantData )   //we need to first time generate the encounter participant data:
        {
            this.generateParticipantData( encounterFrontmatterEntity );
            //console.log( "createPArticpantdata for " + this.id );
            //console.log(encounterFrontmatterEntity);
        }
        else    //or just load that data:
        {
            //console.log( "load participant data for " + this.id );
            this.participantData = structuredClone( encounterFrontmatterEntity.participantData );
            if( !this.participantData.conditions )
            {
                this.participantData.conditions = [];
            }
            if( this.participantData.showImage === undefined )
            {
                this.participantData.showImage = true;
            }
            if( this.participantData.ac !== undefined )
            {
                this.participantData.ac = String( this.participantData.ac );
            }
        }
    }

    generateParticipantData( encounterFrontmatterEntity: Readonly<EncounterParticipantYAML> )
    {
        switch( encounterFrontmatterEntity.kind )
        {
            case "character":
                this.generateParticipantDataCharacter( encounterFrontmatterEntity );
                break;
            case "npc":
                this.generateParticipantDataNPC( encounterFrontmatterEntity );
                break;
            case "monster":
                this.generateParticipantDataMonster( encounterFrontmatterEntity );
                break;
            default:
                new Notice( "entity kind " + encounterFrontmatterEntity.kind + " unknown" );
                break;
        }
    }

    generateParticipantDataCharacter( encounterFrontmatterEntity: Readonly<EncounterParticipantYAML> )
    {
        console.log( "(re)generate character particiant data: " + encounterFrontmatterEntity.name);
        const character = this.fixedData as CharacterYAML | null;
        this.participantData =
        {
            name: character?.name || "Untitled Character",
            initiative: null,
            conditions: [],
            attitude: "friendly"
        };
    }

    //called when data is loaded from NPC file
    generateParticipantDataNPC( encounterFrontmatterEntity: Readonly<EncounterParticipantYAML> )
    {
        console.log( "(re)generate NPC particiant data: " + encounterFrontmatterEntity.name );
        const npc = this.fixedData as CharacterYAML | null;

        console.log( this.fixedData );

        const iniBonus = npc?.iniBonus ?? (npc as any)?.inibonus ?? 0;
        const ini = rollD20() + iniBonus;

        this.participantData =
        {
            name: npc?.name || "Untitled NPC",
            initiative: ini,
            conditions: [],
            attitude: npc?.attitude || "neutral",
            ac: npc?.ac?.toString() ?? "10",
            hpMax: npc?.hpMax ?? 20,          //this would overwrite a real 0
            hpCurrent: npc?.hpMax ?? 20,
            iniBonus: npc?.iniBonus ?? 0
        }
    }

    generateParticipantDataMonster( encounterFrontmatterEntity: Readonly<EncounterParticipantYAML> )
    {
        // get relevant settings
        const rollHealthpoints = this.plugin.settings.rollHealthpoints;
        const beast = this.fixedData as MyBeast | null;

        let ac = "10";
        let hp = 10;
        let iniBonus = 0;

        if( beast )
        {
            ac = BeastUtils.getArmorClass( beast );
            hp = BeastUtils.getHP( beast, this.plugin.settings.rollHealthpoints ).value;
            iniBonus = BeastUtils.getIniBonus( beast );
            console.log( "iniBonus: " + iniBonus );
            console.log( "ac: " + ac );
            console.log( "hp: " + hp );
        }

        this.participantData =
        {
            name: beast?.name || "Unknown Monster",
            initiative: rollD20() + iniBonus,
            conditions: [],
            attitude: "hostile",
            ac: ac,
            hpMax: hp,          //this would overwrite a real 0
            hpCurrent: hp,
            iniBonus: iniBonus,
            showImage: true,
        }

        console.log( "generate monster " + this.participantData.name + ": ini=" + this.participantData.initiative + " ("+ iniBonus+")" )
    }

    public resetLiveValues()
    {
        const preservedName = this.participantData.name;    //want to keep the name
        const preservedShowImage = this.participantData.showImage;

        this.generateParticipantData( this.rawEntity );

        this.participantData.name = preservedName;
        this.participantData.showImage = preservedShowImage;
    }

    private openConditionsModal( onChanged: () => Promise<void> )
    {
        new ConditionsModal(
            this.plugin.app,
            `Set conditions for ${this.participantData.name}`,
            CONDITIONS,
            this.participantData.conditions,
            async ( conditions: string[] ) =>
            {
                this.participantData.conditions = conditions;
                await onChanged();
            }
        ).open();
    }

    private openEditModal(type: "damage" | "heal" | "initiative" | "name", onChanged: () => Promise<void>)
    {
        let title: string;
        let label: string;
        let defaultValue = 0;

        switch( type )
        {
            case "damage":
                if( (this.participantData.hpCurrent === undefined || this.participantData.hpMax === undefined) ) return;
                title = `💥 Damage for ${this.participantData.name}`;
                label = "Damage:";
                break;
            case "heal":
                if( (this.participantData.hpCurrent === undefined || this.participantData.hpMax === undefined) ) return;
                title =  `✨ Healing for ${this.participantData.name}`;
                label = "Healing:";
                break;
            case "initiative":
                title =  `Set initiative for ${this.participantData.name}`;
                label = "Initiative:";
                defaultValue = this.participantData.initiative ?? 0;
                break;
            case "name":
                title = `Change Name:`;
                label = "Name:";
                break;
        }

        //1. text input
        if( type === "name" )
        {
            new TextInputModal( this.plugin.app, title, label, async (value: string) =>
                {
                    if( value.trim().length> 0 )
                    {
                        this.participantData.name =value.trim();
                        await onChanged();
                    }
                }, this.participantData.name ).open();
            return;
        }

        //2. numeric input
        new NumInputModal( this.plugin.app, title, label, async (amount: number) =>
            {
                // 1. Mathematische Berechnung durchführen
                switch( type )
                {
                    case "damage":
                        this.participantData.hpCurrent = Math.max(0, (this.participantData.hpCurrent ?? 0) - amount);
                        break;
                    case "heal":
                        //console.log("BEFORE heal:", this.participantData.hpCurrent, this.participantData.hpMax);
                        this.participantData.hpCurrent = Math.min(this.participantData.hpMax ?? 10, (this.participantData.hpCurrent ?? 0) + amount);
                        //console.log("AFTER heal:", this.participantData.hpCurrent);
                        break;
                    case "initiative":
                        this.participantData.initiative = amount;
                        break;
                }
                await onChanged();
            },
            defaultValue
        ).open();
    }

    public fillStatblockData( forceUpdate: boolean = false ): void
    {
        const isMonster = this.kind === "monster";
        const fixedData: any = this.fixedData;

         if (this.renderStatblock && !forceUpdate) return;

    }


    getHPObject()
    {
        const current = this.participantData?.hpCurrent ?? 0;
        const max = this.participantData?.hpMax ?? 0;
        const pct = max > 0 ? (current / max) * 100 : 0;

        return {
            hpCurrent: current,
            hpCurrentValid: this.participantData?.hpCurrent !== undefined,
            hpMax: max,
            hpMaxValid: this.participantData?.hpMax !== undefined,
            percentage: Math.max(0, Math.min(100, pct)),
            percentageValid:  max > 0
        }
    }

    renderRow( root: HTMLElement, isActive: boolean, onChanged: () => Promise<void> )
    {
        const row = root.createEl("tr", { cls: "tools-for-5e-encounter-row " + this.kind + " " + this.participantData.attitude + (isActive ? " is-active" : "")});

        //1. icon
        const iconCell  = row.createEl( "td", { cls: "col-icon"} );
        setIcon( iconCell, this.icon );

        //2. ini
        const iniText = this.participantData.initiative !== null ? String(this.participantData.initiative) : "—";
        const iniCell = row.createEl( "td", {cls: "col-ini" });
        iniCell.createEl( "div", {text: iniText} );
        const btnWrapper = iniCell.createDiv({ cls: "row-action-buttons" });
        const iniBtn = btnWrapper.createEl("button", { cls: "clickable-icon tools-for-5e-row-btn btn-damage",  title: "Add damage" });
        setIcon(iniBtn, "edit");
        iniBtn.addEventListener("click", () => this.openEditModal( "initiative", onChanged ));



        //3. name
        const nameCell = row.createEl("td", { cls: "col-name" });
        nameCell.createEl("div", { text: this.participantData.name });

        const nameBtnWrapper = nameCell.createDiv({ cls: "row-action-buttons" });
        const nameEditBtn = nameBtnWrapper.createEl("button", { cls: "clickable-icon tools-for-5e-row-btn", title: "Rename" });
        setIcon(nameEditBtn, "pencil");
        nameEditBtn.addEventListener("click", () => this.openEditModal( "name", onChanged ));
        //4. actions

        const actionsCell = row.createEl( "td", { cls: "col-actions" });
        const actionsBtnWrapper = actionsCell.createDiv({ cls: "row-action-buttons" });
        if( this.kind === "monster" || this.kind === "npc" )    // only monsters and npcs are completely tracked
        {
            const dmgBtn = actionsBtnWrapper.createEl("button", { cls: "clickable-icon tools-for-5e-row-btn btn-damage",  title: "Add damage" });
            setIcon(dmgBtn, "swords");
            dmgBtn.addEventListener("click", () => this.openEditModal( "damage", onChanged ));

            const healBtn = actionsBtnWrapper.createEl("button", { cls: "clickable-icon tools-for-5e-row-btn btn-damage",  title: "Add healing" });
            setIcon(healBtn, "sparkles");
            healBtn.addEventListener("click", () => this.openEditModal( "heal", onChanged ));
        }
        else    // players are not tracked by DM
        {
        }
        const deleteBtn = actionsBtnWrapper.createEl("button", { cls: "clickable-icon tools-for-5e-row-btn btn-damage",  title: "Delete participant" });
        setIcon(deleteBtn, "trash");
        deleteBtn.addEventListener("click", () =>
        {
            new ConfirmModal(
                this.plugin.app, "Remove participant",
                `Remove "${this.participantData.name}" from this encounter?`,
                async () =>
                {
                    await this.myEncounter.removeParticipant( this.id );
                }
            ).open();
        });





        //5. HP
        const hpCell = row.createEl("td", { cls: "col-hp" });
        const hp = this.getHPObject();

        let hpString: string = "";
        if( hp.hpCurrentValid )
        {
            hpString = String( hp.hpCurrent );

            if( hp.hpCurrent === 0 )
                row.addClass("is-defeated");
        }

        if( hp.hpMaxValid )
        {
            hpString += ` (${hp.hpMax})`
        }

        if( hp.percentageValid)
        {
            hpCell.style.setProperty("--hp-percent", `${ hp.percentage}%`);
            if( hp.percentage <= 50 )
                hpCell.addClass("is-bloodied");
        }

        hpCell.createEl("span", { cls: "hp-display-text", text: hpString });

        // 5.5 AC
        const acCell = row.createEl("td", { cls: "col-ac-cr" });
        const ac = this.participantData?.ac;
        const item = this.fixedData;
        const cr = item && "cr" in item ? BeastUtils.getCR(item as MyBeast) : "";
        acCell.createEl("div", { cls: "ac-display-text", text: ac });
        if( cr )
        {
            acCell.createEl("div", { cls: "cr-display-text", text: `(CR ${cr})` });
        }


        // 6. show
        const showCell = row.createEl("td", { cls: "col-show" });
        if( this.kind === "monster" )
        {
            const showImageToggle = showCell.createEl("input", {
                type: "checkbox",
                cls: "tools-for-5e-row-checkbox",
                attr: { title: "Show image in player display" }
            }) as HTMLInputElement;
            showImageToggle.checked = this.participantData.showImage ?? true;
            showImageToggle.addEventListener("change", async () =>
            {
                this.participantData.showImage = showImageToggle.checked;
                await onChanged();
            });
        }

        //7. status
        const statusCell = row.createEl("td", { cls: "col-status" });
        if( (this.participantData.conditions?.length ?? 0) > 0 )
        {
            const conditionsWrapper = statusCell.createEl( "div", { cls: "conditions-list"} );
            for( const condition of this.participantData.conditions )
            {
                conditionsWrapper.createEl( "span", { cls: "conditions-badge", text: condition } );
            }
        }
        const statusButtonWrapper = statusCell.createEl( "div", {cls: "row-action-buttons"});
        const statusEditButton = statusButtonWrapper.createEl( "button", {cls: "clickable-icon tools-for-5e-row-btn", title: "Set conditions" } );
        setIcon( statusEditButton, "sparkle" );
        statusEditButton.addEventListener("click", () => this.openConditionsModal( onChanged ) );

        //9. display button:
        const displayCell = row.createEl("td", { cls: "col-display" });
        const displayCellBtn = displayCell.createEl("button", { cls: "clickable-icon tools-for-5e-control-btn", title: "Display for player" });
        setIcon(displayCellBtn, "info");

        displayCellBtn.addEventListener("click", async () =>
        {
            //await this.plugin.openPlayerWindow();
            //await this.showParticipantForPlayer( this.encounter_pos );
            //show Participant for DM
            //renderDetail --> have to set .detail_pos
            this.myEncounter.setDetailParticipant( this );
            this.myEncounter.refresh();
        });
    }

    renderDetail( root: HTMLElement )
    {
        //console.log( this.fixedData );

        root.empty();

        if( this.kind === "monster" )
        {
            if( !this.fixedData )
            {
                 root.createEl("p", { text: "Failed loading stat block." });
                 return;
            }

            const hp = this.getHPObject();

            //console.log( hp );
            BeastUtils.createStatBlock( root, (this.fixedData as MyBeast), this.plugin,
                {   hp: String( hp.hpCurrentValid ? hp.hpCurrent : "?" ),
                    name: this.participantData.name,
                    conditions: "",
                    ...(this.participantData.ac !== undefined && { ac: this.participantData.ac }) } );

        }
        else
        {
            const statblock = root.createEl( "div", { cls: "tools-for-5e-statblock-container" });
            const header = statblock.createEl( "div", { cls: "tools-for-5e-statblock-header" });
            const headerLeft = header.createEl( "div",  { cls: "tools-for-5e-statblock-header-left" });

            const level = (this.fixedData as any)?.level ?? "?";
            const className = (this.fixedData as any)?.["class"] || "class unknown";
            const race = (this.fixedData as any)?.race || "";
            const temp = `Level ${level} ${className}, ${race}`;

            headerLeft.createEl( "div", { cls: "title", text: `${this.participantData.name}` } );
            headerLeft.createEl( "hr", { attr: { style: "border-color: #9c2b1b; margin: 5px 0;" } });
            headerLeft.createEl( "div", { cls: "subtitle", text: `${temp}` });

            const acWrapper = header.createEl("div", { cls: "stat-badge-stacked ac-badge" });
            const acIconContainer  = acWrapper.createEl("div", { cls: "stat-icon-stacked" });
            const acValueBox = acWrapper.createEl("div", { cls: "stat-value-overlay", text: String( (this.fixedData as any)?.ac ?? "") });
            setIcon( acIconContainer, "shield" );

            const hp = this.getHPObject();
            const hpWrapper = header.createEl("div", { cls: "stat-badge-stacked hp-badge" });
            const hpIconContainer  = hpWrapper.createEl("div", { cls: "stat-icon-stacked" });
            const hpValueBox = hpWrapper.createEl("div", { cls: "stat-value-overlay", text: String( hp.hpCurrentValid ? hp.hpCurrent : "?" ) });
            setIcon( hpIconContainer, "heart" );



            this.createProperty( headerLeft, "AC: " , (this.fixedData as any)?.ac );
            this.createProperty( headerLeft, "Ini Bonus: " , (this.fixedData as any)?.iniBonus );

            //also add the rest of the file?

        }
    }

    createProperty( container: HTMLElement, title: string, content: string )
    {
        let propertyDiv = container.createEl( "div", { cls: "" } );
        propertyDiv.createEl( "span", {cls: "tools-for-5e-statblock-smalltext-emph", text: `${title}`})
        propertyDiv.createEl( "span", {cls: "tools-for-5e-statblock-smalltext-red", text: `${content}` })
    }

}

// main encounter view - responsible for loading the encounter!
export class MyEncounterView extends ItemView
{
    //global encounter data
    private encounter_file: TFile | null = null;    //encounter file, important for saving!
    private encounter_name: string;
    private encounter_round: number;
    private encounter_pos: number;
    private detailParticipant: EncounterParticipant;

    //live participant array:
    liveParticipants: EncounterParticipant[] = [];

    constructor( leaf: WorkspaceLeaf, public plugin: ToolsFor5e )
    {
       super(leaf);
       //this.encounter_name = "test";
    }

    setDetailParticipant( part: EncounterParticipant ) // needed so Participants can change what is displayed in the DM detail View
    {
        this.detailParticipant = part;
    }


    getViewType() { return ENCOUNTER_VIEW; }
    getDisplayText() { return this.encounter_name ?? "Encounter Tracker"; }
    getIcon() { return "swords"; }

    //this is called after the view is displayed ad put in focus    --> load data from file and everything else. references to players and npcs via file path and to monsters via source&name
    async loadEncounter( file: TFile )
    {
        //console.log( "I have access to " + this.plugin.myBestiary.getItemCount() + " monsters" );
        this.encounter_file = file;
        this.liveParticipants = [];
        this.encounter_name = this.encounter_file.basename;
        this.updateTabTitle();


        // 1. make sure later base data exist, if not create it. especially id is needed for saving changes to the correct entry.
        // EDIT FRONTMATTER DIRECTLY:
        await this.plugin.app.fileManager.processFrontMatter( this.encounter_file,
        ( fm ) =>
        {
            if( !fm || fm.type !== "encounter" || !fm.participants )
            {
                console.log("no encounter!")
                return;
            }
            this.encounter_name = fm?.name ?? file.basename;
            this.updateTabTitle();
            this.encounter_pos = fm?.current_pos ?? 0;
            this.encounter_round = fm?.current_round ?? 0;

            if (!fm.participants || !Array.isArray(fm.participants))
            {
                console.log("no participants!")
                return;
            }

            const fmParticipants = fm.participants as any[];
            fmParticipants.forEach(
            (p, i) =>
            {
                if( !p.id )
                {
                    p.id = "id_" + Math.random().toString(36).substring(2, 9) + "_" + Date.now();
                }
                if( !p.name )
                {
                    p.name = "participant_" + i;
                }
                if( !p.kind )
                {
                    p.kind = "undefined";   //--> ignore?
                }
                if( !p.ref )
                {
                    p.ref = "undefined";
                }

                if (p.kind === 'character' || p.kind === 'npc')
                {
                    const file = this.plugin.app.vault.getAbstractFileByPath(p.ref);
                    if( !file )
                    {
                        console.warn( "file not found for " + p.ref );
                        return; // Springt im forEach zum nächsten Eintrag
                    }
                }

                console.log( "loadEncounter(): load participant: " + p.name );
                const newParticipant = new EncounterParticipant( p, this.plugin, this );   //<-- gets
                this.liveParticipants.push( newParticipant );
            });
        });

        await this.save();
        this.sortParticipantsByInitiative();
        const parti = this.liveParticipants[ this.encounter_pos ];
        if( parti )
        {
            this.detailParticipant = parti;
        }
        this.render();
    }

    private updateTabTitle()
    {
        (this.leaf as any).updateHeader?.();

        // View-Header (oben mittig im View selbst) aktualisieren:
        const titleEl = this.containerEl.querySelector( ".view-header-title" );
        if( titleEl )
        {
            titleEl.textContent = this.getDisplayText();
        }
    }

    private sortParticipantsByInitiative(): void
    {
        this.liveParticipants.sort(
            (a, b) =>
            {
                const initA = a.participantData.initiative ?? -99;
                const initB = b.participantData.initiative ?? -99;

                if (initA !== initB)    //decreasing (highest ini @ top!)
                {
                    return initB - initA;
                }

                const bonusA = a.participantData.iniBonus ?? 0;
                const bonusB = b.participantData.iniBonus ?? 0;
                if (bonusA !== bonusB)  //decresing iniBonus
                {
                    return bonusB - bonusA;
                }

                //prefer characters
                if (a.kind === "character" && b.kind !== "character") return -1;
                if (b.kind === "character" && a.kind !== "character") return 1;

                return a.id.localeCompare( b.id );  //final deterministic fallback
            }
        );
    }

    async onOpen()
    {
        this.render();
    }

    public async removeParticipant( id: string )
    {
        if( !this.encounter_file ) return;

        // remove from frontmatter:
        await this.plugin.app.fileManager.processFrontMatter( this.encounter_file, ( fm ) =>
        {
            if( !fm || fm.type !== "encounter" || !Array.isArray( fm.participants ) ) return;
            fm.participants = fm.participants.filter( ( p: any ) => p && p.id !== id );
        });

        //remove from live list:
        const removedIndex = this.liveParticipants.findIndex( p => p.id === id );
        if( removedIndex === -1 ) return;

        const removed = this.liveParticipants[ removedIndex ];
        this.liveParticipants.splice( removedIndex, 1 );

        //update position indices:
        if( removedIndex < this.encounter_pos )
        {
            this.encounter_pos--;           // ein Eintrag vor der aktuellen Position fiel weg
        }
        if( this.encounter_pos >= this.liveParticipants.length )
        {
           this.encounter_pos = 0;
           this.encounter_round++;
        }

        // update detail view
        if( this.detailParticipant === removed )
        {
            this.detailParticipant = this.liveParticipants[ this.encounter_pos ] as EncounterParticipant;
        }

        await this.save();
        this.render();
    }

    getState(): any
    {
        return { filePath: this.encounter_file?.path ?? null };
    }

    async setState( state: any, result: any )
    {
        if( state?.filePath )
        {
            const file = this.plugin.app.vault.getAbstractFileByPath( state.filePath );
            if( file instanceof TFile )
            {
                await this.loadEncounter( file );
            }
        }
        await super.setState( state, result );
    }

    async onClose()
    {
        //save stuff here!
        this.plugin.clearPlayerWindow( "black" );
        await this.save();
        this.liveParticipants = [];
    }

    public refresh(): void
    {
        this.render();
    }

    private render()
    {
        const root = this.contentEl;
        root.empty();

        const container = root.createEl( "div", { cls: "tools-for-5e-encounter-container" } );

        const header = container.createEl("div", { cls: "tools-for-5e-encounter-header" } );
        header.createEl( "span", { text: this.encounter_name, cls: "tools-for-5e-encounter-header-title"} )

        const controlsContainer = header.createDiv({ cls: "tools-for-5e-encounter-controls" });

        const prevBtn = controlsContainer.createEl("button", { cls: "clickable-icon tools-for-5e-control-btn" });
        setIcon(prevBtn, "arrow-left" );
        prevBtn.addEventListener( "click", () => this.previousTurn() );

        controlsContainer.createSpan({ text: `Runde ${this.encounter_round}`,  cls: "tools-for-5e-round-display" });

        const nextBtn = controlsContainer.createEl("button", { cls: "clickable-icon tools-for-5e-control-btn" });
        setIcon(nextBtn, "arrow-right" );
        nextBtn.addEventListener( "click", () => this.nextTurn() );

        const displayBtn = controlsContainer.createEl("button", { cls: "clickable-icon tools-for-5e-control-btn", title: "Display for player" });
        setIcon(displayBtn, "eye");
        displayBtn.addEventListener("click", async () =>
        {
            await this.plugin.openPlayerWindow();
            await this.showParticipantForPlayer( this.encounter_pos );
        });

        const undisplayBtn = controlsContainer.createEl("button", { cls: "clickable-icon tools-for-5e-control-btn", title: "Hide for player" });
        setIcon(undisplayBtn, "eye-off");
        undisplayBtn.addEventListener("click", async () =>
        {
            //await this.plugin.openPlayerWindow();
            await this.plugin.clearPlayerWindow();
        });

        const reloadBtn = controlsContainer.createEl("button", { cls: "clickable-icon tools-for-5e-control-btn btn-reload", title: "Reload encounter" });
        setIcon(reloadBtn, "refresh-cw");
        reloadBtn.addEventListener("click", async () =>
        {
            if( this.encounter_file )
                await this.loadEncounter( this.encounter_file );
        });

        const resetBtn = controlsContainer.createEl("button", { cls: "clickable-icon tools-for-5e-control-btn btn-reset", text: "reset", title: "reset" });
        //setIcon( resetBtn, "refresh-cw" );
        resetBtn.addEventListener("click", () =>
        {
            this.resetEncounter();
        });


        //1. display encounter information: name, current round, maybe a note?
        if( this.liveParticipants.length === 0 )
        {
            container.createEl("div", { text: "no participants!" });
            return;
        }

        const mainLayout = container.createEl("div", { cls: "tools-for-5e-encounter-layout" });

        const listSection = mainLayout.createEl("div", { cls: "tools-for-5e-encounter-list-container" });

        //create table header:
        const table = listSection.createEl("table", { cls: "tools-for-5e-encounter-table" });
        const thead = table.createEl( "thead" );
        //1. ini
        //2. icon
        //3. name
        //4. actions
        //5. HP
        //5.5 AC
        //6. show
        //7. status
        //8.
        const headerRow = thead.createEl( "tr" );
        headerRow.createEl( "th", { text: "", cls: "col-icon" } );
        headerRow.createEl( "th", { text: "ini", cls: "col-ini" } );
        headerRow.createEl( "th", { text: "name", cls: "col-name" } );
        headerRow.createEl( "th", { text: "actions", cls: "col-actions" } );
        headerRow.createEl( "th", { text: "HP", cls: "col-hp" } );
        headerRow.createEl( "th", { text: "AC (CR)", cls: "col-ac" } );
        headerRow.createEl( "th", { text: "show", cls: "col-show" } );
        headerRow.createEl( "th", { text: "status", cls: "col-status" } );
        headerRow.createEl( "th", { text: "display", cls: "col-display" } );

        const tbody = table.createEl( "tbody" );

        //2. display this.participants in a list with the encounter_pos marked
        this.sortParticipantsByInitiative();
        for( const index in this.liveParticipants )
        {
            // [index]?. --> checkt vorher ob index existiert
            this.liveParticipants[index]?.renderRow( tbody, Number( index ) === this.encounter_pos, async () => { await this.save(); this.render() } ); //add what is called after
        }

        this.renderDifficultySummary( listSection );

        const detailSection = mainLayout.createEl("div", { cls: "tools-for-5e-encounter-detail-container" });
        //const activeParticipant = this.liveParticipants[ this.encounter_pos ];
        //const detailParticipant = this.liveParticipants[ this.detail_pos ];
        if( this.detailParticipant )
        {
            //this should be independet of the list, so that the DM can see the informetion they want
            this.detailParticipant.renderDetail( detailSection );
            //this.showParticipantForPlayer( this.encounter_pos );     //update that only when button is pressed
        }
        else
        {
            detailSection.createEl("div", { cls: "no-active-combatant", text: "No participant" });
        }
    }

    private renderDifficultySummary( parentEl: HTMLElement )
    {
        // Ruft deine Berechnungsroutine auf
        const { difficulty, baseXP, adjustedXP, groupBudget } = this.calculateEncounterDifficulty();

        // Erstellt den Container für das Fazit
        const summaryBox = parentEl.createEl("div", { cls: "tools-for-5e-encounter-difficulty" });

        // Passende Obsidian-Theme-Farbe je nach Bedrohungsstufe wählen
        let badgeColor = "var(--text-muted)";
        if (difficulty === "Easy") badgeColor = "var(--text-success)";
        if (difficulty === "Medium") badgeColor = "var(--text-warning)";
        if (difficulty === "Hard") badgeColor = "orange";
        if (difficulty === "Deadly") badgeColor = "var(--text-error)";

        // UI-Elemente befüllen
        const titleEl = summaryBox.createEl("h3", { text: `Difficulty: ` });
        titleEl.createEl("span", { text: difficulty }).style.color = badgeColor;
        summaryBox.createEl("p", {
            text: `party thresholds:`,
            cls: "tools-for-5e-encounter-difficulty-details-one"
        });
        summaryBox.createEl("p", {
            text: `easy: ${groupBudget.easy} XP | medium: ${groupBudget.medium} XP | hard: ${groupBudget.hard} XP | deadly: ${groupBudget.deadly} XP`,
            cls: "tools-for-5e-encounter-difficulty-details-two"
        });
        summaryBox.createEl("p", {
            text: `monster XP:`,
            cls: "tools-for-5e-encounter-difficulty-details-one"
        });
        summaryBox.createEl("p", {
            text: `base: ${baseXP} XP | adjusted: ${adjustedXP} XP`,
            cls: "tools-for-5e-encounter-difficulty-details-two"
        });

        // Minimales CSS-Styling, das sich nahtlos in die Sidebar einfügt
        summaryBox.style.padding = "10px";
        summaryBox.style.marginTop = "15px";
        summaryBox.style.borderRadius = "4px";
        summaryBox.style.border = "1px solid var(--background-modifier-border)";
        summaryBox.style.backgroundColor = "var(--background-secondary)";
    }

    private async nextTurn()
    {
        this.encounter_pos++;
        if( this.encounter_pos >= this.liveParticipants.length )
        {
            this.encounter_pos = 0;
            this.encounter_round++;
        }

        //update the DM details this.detailParticipant
        const parti = this.liveParticipants[ this.encounter_pos ];
        if( parti )
        {
            this.detailParticipant = parti;
        }


        await this.save();
        this.render();

        this.showParticipantForPlayer( this.encounter_pos );
    }

    private async previousTurn()
    {
        this.encounter_pos--;
        if( this.encounter_pos < 0 )
        {
            if( this.encounter_round >= 1 )
            {
                this.encounter_round--;
                this.encounter_pos = this.liveParticipants.length - 1;
            }
            else
            {
                this.encounter_pos = 0;
                new Notice( "The encounter just started - cannot go back!" );
                return;
            }
        }
        if( this.encounter_round < 0 )
            this.encounter_round = 0;
        if( this.encounter_pos < 0 )
            this.encounter_pos = 0;

        //update the DM details this.detailParticipant
        const parti = this.liveParticipants[ this.encounter_pos ];
        if( parti )
        {
            this.detailParticipant = parti;
        }

        await this.save();
        this.render();

        this.showParticipantForPlayer( this.encounter_pos );
    }

    private async showParticipantForPlayer( index: number )
    {
        //console.log( index );
        const activeParticipant = this.liveParticipants[ index ];
        //    console.log( activeParticipant );
        if( activeParticipant )
        {
            //dead participants are not shown
            const hp = activeParticipant.getHPObject();
            if( hp.hpCurrentValid )
            {
                if( hp.hpCurrent === 0 )
                {
                    return;
                }
            }
            await this.showParticipantImage( activeParticipant );
        }
    }

    private async resetEncounter()
    {
        const title = "Reset encounter";
        const message = "Would you really like to reset this encounter? All HP's will be reset to max and all conditions cleared.";

        new ConfirmModal( this.plugin.app, title, message, async () =>
        {
            //this will only be executed upon "OK"
            this.encounter_pos = 0;
            this.encounter_round = 0;

            this.liveParticipants.forEach( (participant) =>
            {
                participant.resetLiveValues();
            });

            this.sortParticipantsByInitiative();

            if( !this.encounter_file )
            {
                console.warn( "no active encounter file");
                return;
            }

            await this.plugin.app.fileManager.processFrontMatter( this.encounter_file, (fm) =>
            {
                if( !fm || fm.type !== "encounter" )
                    return;

                fm.current_round = 0;
                fm.current_pos = 0;

                // resets variable data
                if( fm.participants && Array.isArray( fm.participants ) )
                {
                    fm.participants.forEach( (fmParticipant: any) =>
                    {
                        const liveParticipant = this.liveParticipants.find(p => p.id === fmParticipant.id);
                        if( liveParticipant )
                        {
                             fmParticipant.participantData = { ...liveParticipant.participantData };
                        }
                    });
                }
            });

            this.render();
        }).open();
    }

    private async showParticipantImage( participant: EncounterParticipant )
    {
        // not a monster
        if( participant.kind !== "monster" )
        {
            await this.plugin.showTextInPlayerWindow( participant.participantData.name );
            return;   // maybe show name?
        }

        // not shown at all
        if( participant.participantData.showImage === false )
        {
            await this.plugin.clearPlayerWindow();
            return;   // Flag deaktiviert -> nichts tun, Fenster bleibt wie es ist
        }


        const beast = participant.fixedData as MyBeast | null;
        const srcData = this.plugin.getBase64ImageAsSrcData( beast?.fluffImage ?? "" )

        if( !srcData )
        {
            await this.plugin.showTextInPlayerWindow( participant.participantData.name );
            return;
        }

        await this.plugin.showImageInPlayerWindowSrc( srcData, participant.participantData.name );
    }

    //saves back to frontmatter:
    // a) global encounter variables
    // b) liveParticipants.participantsData
    private async save()
    {
        if (!this.encounter_file)
        {
            console.log( "save(): file not found");
            return;
        }

        await this.app.fileManager.processFrontMatter( this.encounter_file, ( encounterFrontmatter ) =>
        {

            // only save if correct type
            if( encounterFrontmatter.type !== "encounter" )
            {
                console.error("No encounter file. Abort! Abort!");
                return;
            }

            //save current state of the encounter in this.file's frontmatter
            encounterFrontmatter.current_pos = this.encounter_pos;
            encounterFrontmatter.current_round = this.encounter_round;

            const fmParticipants = encounterFrontmatter.participants as any[];   //participants from frontmatter
            //loop through currently loaded participants
            this.liveParticipants.forEach( ( liveParticipant ) =>
            {
                // matching via id
                const existingFmEntry = fmParticipants.find( p => p.id === liveParticipant.id );    //this is a reference, so it can be used to save data

                if( existingFmEntry )
                {
                    // UPDATE: Parameter aktualisieren
                    existingFmEntry.participantData = {...liveParticipant.participantData};
                }
            });

            //encounterFrontmatter.participants = fmParticipants; //just in case somehow its not saved... or so...
        });
    }




    public calculateEncounterDifficulty(): { difficulty: string; baseXP: number; adjustedXP: number, groupBudget: typeof groupBudget }
    {
        const playerLevels: number[] = [];
        const enemyXps: number[] = [];

        // 1. Teilnehmer filtern und relevante Daten sammeln
        for (const p of this.liveParticipants) {
            if (p.kind === "character" && p.fixedData)
            {
                // Holt das Level aus dem CharacterYAML (passe das Feld an dein Interface an, z.B. .level oder .lvl)
                const charData = p.fixedData as CharacterYAML;
                const lvl = charData.level;
                if (lvl !== undefined)
                {
                    playerLevels.push(lvl);
                }
            }
            else if (p.kind === "monster" && p.fixedData)
            {
                const monsterData = p.fixedData as MyBeast;
                // Nutzt den im Bestiary vorbereiteten, schnellen XP-Zahlenwert
                enemyXps.push(monsterData.xp ?? 0);
            }
            else if (p.kind === "npc" && p.fixedData)
            {
                const npcData = p.fixedData as CharacterYAML;
                const lvl = npcData.level ?? 1;
                const attitude = p.participantData?.attitude ?? "neutral";
                if (attitude === "friendly")
                {
                    playerLevels.push(lvl);
                }
                else if (attitude === "hostile")
                {
                    enemyXps.push( getXpForHostileNpc( lvl ) );
                }
            }
        }

        // Wenn keine Spieler oder keine Monster da sind, gibt es nichts zu rechnen
        const groupBudget = { easy: 0, medium: 0, hard: 0, deadly: 0 };

        if (playerLevels.length === 0 || enemyXps.length === 0) {
            return { difficulty: "Empty", baseXP: 0, adjustedXP: 0, groupBudget: groupBudget };
        }

        // 2. Gesamtbudget der Charakter-Gruppe aufsummieren
        for (const lvl of playerLevels)
        {
            const thresh = XP_THRESHOLDS[lvl] || XP_THRESHOLDS[1];
            if (thresh)
            {
                groupBudget.easy += thresh.easy;
                groupBudget.medium += thresh.medium;
                groupBudget.hard += thresh.hard;
                groupBudget.deadly += thresh.deadly;
            }
        }

        // 3. Basis-XP der Monster addieren
        const baseXP = enemyXps.reduce((sum, xp) => sum + xp, 0);
        const monsterCount = enemyXps.length;

        // 4. Multiplikator für die Monster-Anzahl bestimmen
        const enemyCount = enemyXps.length;
        const playerCount = playerLevels.length; // PCs + freundliche NPCs
        const multipliers = [1, 1.5, 2, 2.5, 3, 4];

        let multiplierIndex = 0;
        if (enemyCount === 2) multiplierIndex = 1;
        else if (enemyCount >= 3 && enemyCount <= 6) multiplierIndex = 2;
        else if (enemyCount >= 7 && enemyCount <= 10) multiplierIndex = 3;
        else if (enemyCount >= 11 && enemyCount <= 14) multiplierIndex = 4;
        else if (enemyCount >= 15) multiplierIndex = 5;

        if (playerCount <= 2)
        {
            multiplierIndex = Math.min(multiplierIndex + 1, multipliers.length - 1);
        }
        else if (playerCount >= 6)
        {
            multiplierIndex = Math.max(multiplierIndex - 1, 0);
        }

        const multiplier = multipliers[multiplierIndex];
        const adjustedXP = baseXP * (multiplier ?? 1);

        // 5. XP-Vergleich zur Ermittlung der Schwierigkeitsstufe
        let difficulty = "Trivial";
        if (adjustedXP >= groupBudget.deadly) difficulty = "Deadly";
        else if (adjustedXP >= groupBudget.hard) difficulty = "Hard";
        else if (adjustedXP >= groupBudget.medium) difficulty = "Medium";
        else if (adjustedXP >= groupBudget.easy) difficulty = "Easy";

        console.log( difficulty );
        console.log( baseXP );
        console.log( adjustedXP );

        return { difficulty, baseXP, adjustedXP, groupBudget };
    }
}

function getXpForHostileNpc(level: number): number
{
    if (level <= 1) return 50;
    if (level === 2) return 100;
    if (level <= 4) return 200;
    if (level <= 6) return 450;
    if (level <= 8) return 700;
    if (level <= 10) return 1100;
    if (level <= 12) return 1800;
    if (level <= 14) return 2300;
    if (level <= 16) return 2900;
    return 3900; // Level 17-20
}
