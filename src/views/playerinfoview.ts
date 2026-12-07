import { ItemView, WorkspaceLeaf, MarkdownRenderer } from "obsidian";
import { BeastUtils } from "../beast"; // adjust path if BeastUtils is in another folder
import type ToolsFor5e from '../main'; // adjust path if needed
import type { DetailData } from "./detailview"; // adjust path to match where DetailData is exported

export const PLAYER_INFO_VIEW = "tools-for-5e-player-info-view";

type PlayerInfoMode = "empty" | "image" | "text" | "detail" | "markdown";

export interface PlayerInfoState
{
    mode: PlayerInfoMode;
    imageSrc?: string | null;
    imagePath?: string | null;
    altText?: string;
    text?: string;
    backgroundColor?: string;
    detailPayload?: DetailData;
}

export class MyPlayerInfoView extends ItemView
{
    private zoomLevel = 1.25;
    private state: PlayerInfoState = { mode: "empty" };
    private containerInnerEl: HTMLDivElement;

    constructor( leaf: WorkspaceLeaf, public plugin: ToolsFor5e )
    {
        super( leaf );
    }

    getViewType(): string { return PLAYER_INFO_VIEW; }
    getDisplayText(): string { return "Player Display"; }
    getIcon(): string { return "monitor"; }

    async setState( state: PlayerInfoState, result: any )
    {
        this.state = { ...state, mode: state?.mode ?? "empty" };

        this.render();
        await super.setState( state, result );
    }

    getState(): any
    {
        return this.state as unknown as any;
    }

    async onOpen()
    {
        this.contentEl.style.padding = "0";
        this.contentEl.style.margin = "0";
        this.contentEl.style.overflow = "hidden";
        this.contentEl.style.position = "relative";
        this.containerInnerEl = this.contentEl.createEl("div", {  cls: "tools-for-5e-player-info-container" });
        this.containerInnerEl.style.width = "100%";
        this.containerInnerEl.style.height = "100%";
        this.containerInnerEl.style.display = "flex";
        this.containerInnerEl.style.flexDirection = "column";

//        this.containerInnerEl.style.margin = "0 0 0 0";

        this.registerDomEvent(this.contentEl, "wheel", (evt: WheelEvent) =>
        {
            if (!evt.ctrlKey && !evt.metaKey) return; // Keep normal scrolling intact
            evt.preventDefault();
            const delta = evt.deltaY < 0 ? 0.1 : -0.1;
            this.setZoom(this.zoomLevel + delta);
        }, { passive: false });

        this.render();
    }

    private setZoom(newZoom: number)
    {
        // Clamp between 60% and 250%
        this.zoomLevel = Math.min(2.5, Math.max(0.6, Math.round(newZoom * 10) / 10));

        const target = this.containerInnerEl?.querySelector(
            ".tools-for-5e-statblock-container, .tools-for-5e-player-info-markdown, .tools-for-5e-player-info-text"
        ) as HTMLElement | null;

        if (target) {
            target.style.zoom = String( this.zoomLevel );
        }
    }

    onResize()
    {
        super.onResize();
        const el = this.containerInnerEl?.querySelector(
            ".tools-for-5e-player-info-markdown"
        ) as HTMLElement | null;

        if (el)
        {
            this.fitTextToContainer(el);
        }
    }

    private render()
    {
        if (!this.containerInnerEl) return;

        const customColor = this.state.backgroundColor || "black";

        const root = this.containerInnerEl;
        root.empty();

        root.style.backgroundColor = customColor;

        switch( this.state.mode )
        {
            case "image":
                this.renderImage();
                break;
            case "text":
                this.renderText();
                break;
            case "markdown":
                this.renderMarkdown();
                break;
            case "detail":
                this.renderDetail();
                break;
            case "empty":
            default:
                break;
        }
    }

    private renderImage()
    {
        let src: string | null = null;

        if( this.state.imageSrc )
        {
            src = this.state.imageSrc;
        }
        else if( this.state.imagePath )
        {
            src = this.app.vault.adapter.getResourcePath( this.state.imagePath );
        }

        if( !src )
        {
            console.error( "no src" );
            return;
        }

        const img = this.containerInnerEl.createEl( "img", { cls: "tools-for-5e-player-info-image" });
        img.src = src;
        img.alt = this.state.altText ?? "";
    }

    private renderText()
    {
        if( !this.state.text ) return;

        this.containerInnerEl.createEl( "div", { cls: "tools-for-5e-player-info-text", text: this.state.text });
    }

    private async renderMarkdown()
    {
        if( !this.state.text ) return;
        const mdEl = this.containerInnerEl.createEl("div", { cls: "tools-for-5e-player-info-markdown" });
        await MarkdownRenderer.render( this.app, this.state.text, mdEl, "", this );

        this.fitTextToContainer( mdEl );
    }

    private async renderDetail()
    {

        const payload = this.state.detailPayload;
        //console.log( payload );
        if (!payload) return;

        const wrapper = this.containerInnerEl.createDiv({ cls: "tools-for-5e-player-info-detail" });

        if ("kind" in payload && payload.kind === "beast")
        {
            BeastUtils.createStatBlock( wrapper, payload.data, this.plugin );
        }
    }

    private fitTextToContainer( el: HTMLElement, minPx = 14, maxPx = 140 )
    {
        const container = this.containerInnerEl;
        if (!container)
            return;

        let low = minPx;
        let high = maxPx;
        let best = minPx;

        while( low <= high )
        {
            const mid = Math.floor((low + high) / 2);
            el.style.fontSize = `${mid}px`;

            const fitsHeight = el.scrollHeight <= container.clientHeight - 32;
            const fitsWidth = el.scrollWidth <= container.clientWidth - 32;

            if( fitsHeight && fitsWidth )
            {
                best = mid;
                low = mid + 1;
            }
            else
            {
                high = mid - 1;
            }
        }
        el.style.fontSize = `${best}px`;
    }

    async onClose()
    {
        this.containerInnerEl.empty();
    }
}
