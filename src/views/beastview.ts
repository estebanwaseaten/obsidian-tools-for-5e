import { EventRef, ItemView, WorkspaceLeaf, SearchComponent, Menu, prepareFuzzySearch, setIcon, Notice } from "obsidian";
import type { MenuItem } from "obsidian";
import { getIconSVG } from "../common";

import { crToNumber } from "../utils/convUtils";
import { addItemToEncounter } from "../utils/encounterUtils";

import { MyBeast, BeastUtils, sizeMap } from "../beast";
import { BeastCompendium } from "../bestiary";
import { MyListView } from "./listview";

export const BEAST_VIEW = "tools-for-5e-beast-pane";


export class MyBeastView extends MyListView<MyBeast>
{
    private filterCrEl!: HTMLElement;

    private crArray: string[] = [];
    private crIndex = new Map<string, Set<number>>();
    private crFilter: string[] = [];

    private typeArray: string[] = [];
    private typeIndex = new Map<string, Set<number>>();
    private typeFilter: string[] = [];
    protected filterTypeEl!: HTMLElement;

    private sizeArray: string[] = [];
    private sizeIndex = new Map<string, Set<number>>();
    private sizeFilter: string[] = [];
    protected filterSizeEl!: HTMLElement;

    getDisplayText(): string { return "D&D Monsters"; }
    getIcon(): string { return "skull"; }
    getViewType(): string { return BEAST_VIEW; }

    //populate elements
    async setupUI()
    {
        super.addSearchBar( "Search monsters..." );

        super.addDefaultFilterElements();

        this.buildCustomFilters();

        super.addDefaultSortElement();
    }

    renderRow( row: HTMLElement, item: MyBeast ): void
    {
        const nameCell = row.createEl("td");
        nameCell.createSpan({ text: item.name });

        const cr = item.cr !== undefined && item.cr !== "" ? `CR ${item.cr}` : "";
        const size = BeastUtils.getSizeString( item );
        const type = BeastUtils.getTypeString( item );
        const sizeType = [ size !== "undefined size" ? size : "", type !== "unknown" ? type : "" ]
            .filter( Boolean ).join( " " );

        const details = [ cr, sizeType, item.source ].filter( Boolean ).join( " · " );
        nameCell.createEl( "div", { text: details, cls: "tools-for-5e-subtext" } );


        const actionCellLink = row.createEl("td", {cls: "listview-action-cell"});
        const linkButton = actionCellLink.createDiv({
            cls: "clickable-icon",
            attr: { "data-action": "link" }
        });
        setIcon(linkButton, "link");

        const actionCellInsert = row.createEl("td", {cls: "listview-action-cell"});
        const insertButton = actionCellInsert.createDiv({
            cls: "clickable-icon",
            attr: { "data-action": "insert" }
        });
        setIcon(insertButton, "plus");

        // more complex: eye button can show image or statblock!
        const actionCellShow = row.createEl("td", {cls: "listview-action-cell"});
        const hasImage = Boolean(item.fluffImage);
        const showButton = actionCellShow.createDiv({
            cls: "clickable-icon",
            attr: { "data-action": hasImage ? "show" : "show-statblock",
                "aria-label": hasImage ? "Click: Image | Shift+Click: Statblock | Right-click: Menu" : "Click: Send statblock to player display" }
        });
        setIcon(showButton, hasImage ? "eye" : "scroll-text");

        // 1. Intercept Shift + Click before the row's generic click handler runs
        showButton.addEventListener("click", async (evt: MouseEvent) => {
            if (evt.shiftKey) {
                evt.stopPropagation(); // Stops the row handler from firing normal "show"
                await this.onItemSelected(item, "show-statblock");
            }
        });

        // 2. Right-Click -> Context menu with both choices
        showButton.addEventListener("contextmenu", (evt: MouseEvent) => {
        evt.preventDefault();
        evt.stopPropagation();

        const menu = new Menu();

        if (hasImage) {
            menu.addItem((itemMenu) => {
                itemMenu.setTitle("Send image to player display")
                    .setIcon("image")
                    .onClick(async () => {
                        await this.onItemSelected(item, "show");
                    });
            });
        }

        menu.addItem((itemMenu) => {
            itemMenu.setTitle("Send full statblock to player display")
                .setIcon("scroll-text")
                .onClick(async () => {
                    await this.onItemSelected(item, "show-statblock");
                });
        });

        menu.showAtMouseEvent(evt);
    });


    }

    async onItemSelected( item: MyBeast, action: string ): Promise<void>
    {
        //new Notice( "BeastView: " + item.name + ": " + action );

        if (action === "default")
        {
            this.plugin.showDetail({ kind: "beast", data: item }, this.leaf );
        }
        else if( action === "link" )
        {
            this.plugin.insertIntoActiveFile( `[[5e:beast:${item.name}]]` );
        }
        else if( action === "insert" )
        {
            addItemToEncounter(
                this.plugin,
                {
                    ref: item.source+":"+item.name,
                    kind: "monster",
                    name: item.name
                });
        }
        else if( action === "show" )
        {
            const srcData = this.plugin.getBase64ImageAsSrcData( item.fluffImage ?? "" );
            if( !srcData )
            {
                new Notice( "No image available for " + item.name );
                return;
            }
            await this.plugin.openPlayerWindow();
            await this.plugin.showImageInPlayerWindowSrc( srcData, item.name );
        }
        else if( action === "show-statblock" )
        {
            await this.plugin.openPlayerWindow();
            await this.plugin.showBeastStatblockInPlayerWindow( item );
        }
    }

    rebuildCustomIndices(): void  //for fast sorting
    {
        this.crIndex.clear();
        this.crArray = [];

        this.allItems.forEach(
            (item: any, i) =>
            {
                const cr = item.cr ?? "";
                let set = this.crIndex.get( cr );
                if( !set )
                {
                    set = new Set<number>();
                    this.crIndex.set( cr, set );
                    this.crArray.push( cr );
                }
                set.add( i );
            }
        );
        this.crArray.sort( (a, b) =>
            {
                const valA = crToNumber( a );
                const valB = crToNumber( b );
                return valA - valB;
            });    //sort by number...


        this.typeIndex.clear();
        this.typeArray = [];

        this.allItems.forEach( ( beast, i ) =>
        {
            for( const type of BeastUtils.getMainTypes( beast ) )
            {
                let set = this.typeIndex.get( type );
                if( !set )
                {
                    set = new Set<number>();
                    this.typeIndex.set( type, set );
                    this.typeArray.push( type );
                }
                set.add( i );
            }
        });
        this.typeArray.sort();

        this.sizeIndex.clear();
        this.allItems.forEach( ( beast, i ) =>
        {
            for( const code of BeastUtils.getSizeCodes( beast ) )
            {
                let set = this.sizeIndex.get( code );
                if( !set ) { set = new Set<number>(); this.sizeIndex.set( code, set ); }
                set.add( i );
            }
        });
    }

    buildCustomFilters(): void
    {
        //custom Filters: filters that are specific to monsters:
        this.filterCrEl = this.headerEl.createDiv({ cls: "tools-for-5e-filter" });
        setIcon(this.filterCrEl, "shield");
        this.filterCrEl.addEventListener("click", (evt) => this.openFilterCrMenu(evt));

        this.filterTypeEl = this.headerEl.createDiv({ cls: "tools-for-5e-filter" });
        setIcon( this.filterTypeEl, "skull" );
        this.filterTypeEl.addEventListener( "click", ( evt ) => this.openFilterTypeMenu( evt ) );

        this.filterSizeEl = this.headerEl.createDiv({ cls: "tools-for-5e-filter" });
        setIcon( this.filterSizeEl, "ruler" );
        this.filterSizeEl.addEventListener( "click", ( evt ) => this.openFilterSizeMenu( evt ) );
    }

    private openFilterCrMenu( evt: MouseEvent )
    {
        const m = new Menu();
        for( const cr of this.crArray )
        {
            m.addItem((item: MenuItem) => {
                item.setTitle(cr)
                    .setChecked?.(this.crFilter.includes(cr))
                    .onClick(() => {
                        const i = this.crFilter.indexOf(cr);
                        i > -1 ? this.crFilter.splice(i, 1) : this.crFilter.push(cr);
                        this.filterAndRender();
                    });
            });
        }
        m.showAtMouseEvent(evt);
    }

    private openFilterTypeMenu( evt: MouseEvent )
    {
        const m = new Menu();
        for( const type of this.typeArray )
        {
            m.addItem( ( item ) =>
            {
                item.setTitle( type )
                    .setChecked( this.typeFilter.includes( type ) )
                    .onClick( () =>
                    {
                        const i = this.typeFilter.indexOf( type );
                        i > -1 ? this.typeFilter.splice( i, 1 ) : this.typeFilter.push( type );
                        this.filterAndRender();
                    });
            });
        }
        m.showAtMouseEvent( evt );
    }

    private openFilterSizeMenu( evt: MouseEvent )
    {
        const m = new Menu();
        for( const code of BeastUtils.SIZE_ORDER.filter( c => this.sizeIndex.has( c ) ) )
        {
            m.addItem( ( item ) =>
            {
                item.setTitle( sizeMap[ code ] ?? code )
                    .setChecked( this.sizeFilter.includes( code ) )
                    .onClick( () =>
                    {
                        const i = this.sizeFilter.indexOf( code );
                        i > -1 ? this.sizeFilter.splice( i, 1 ) : this.sizeFilter.push( code );
                        this.filterAndRender();
                    });
            });
        }
        m.showAtMouseEvent( evt );
    }

    //custom filtering
    applyCustomFilters(items: MyBeast[]): MyBeast[]   //none so far
    {
        let filteredSet = new Set<number>( items.keys() );
        if( this.crFilter.length > 0 )
        {
            let crSet = new Set<number>();
            this.crFilter.forEach(
                cr => {
                    if( this.crIndex.has(cr) )
                    {
                        //crSet = crSet.union( this.crIndex.get(cr)! );
                        crSet = new Set([...crSet, ...this.crIndex.get(cr)!]);
                    }
                }
            );
            //filteredSet = filteredSet.intersection( crSet );
            filteredSet = new  Set([...filteredSet].filter( x => crSet.has(x)));
        }

        if( this.typeFilter.length > 0 )
        {
            let typeSet = new Set<number>();
            for( const t of this.typeFilter )
                typeSet = new Set( [ ...typeSet, ...( this.typeIndex.get( t ) ?? [] ) ] );
            filteredSet = new Set( [ ...filteredSet ].filter( x => typeSet.has( x ) ) );
        }

        if( this.sizeFilter.length > 0 )
        {
            let sizeSet = new Set<number>();
            for( const c of this.sizeFilter )
                sizeSet = new Set( [ ...sizeSet, ...( this.sizeIndex.get( c ) ?? [] ) ] );
            filteredSet = new Set( [ ...filteredSet ].filter( x => sizeSet.has( x ) ) );
        }

        return Array.from( filteredSet, i => items[i] ).filter( (item): item is MyBeast => !!item);
    }

    //custom sorting
    protected getSortOptions()
    {
        return { ...super.getSortOptions(), cr: "CR", type: "Type", size: "Size" };
    }
    protected getSortValue( item: MyBeast, key: string )
    {
        if( key === "cr" )
            return BeastUtils.getCR( item );   // "1/2" -> 0.5

        if( key === "type" )
            return BeastUtils.getMainTypes( item ).join( "/" );

        if( key === "size" )
        {
            const first = BeastUtils.getSizeCodes( item )[0] ?? "M";
            return BeastUtils.SIZE_ORDER.indexOf( first );
        }

        return super.getSortValue( item, key );
    }

}
