import type { ReactNode } from "react";
import { Activity, ArrowLeftRight, BookOpenCheck, Boxes, ChevronRight, ChevronsUpDown, FileClock,
  FolderGit2, GitBranch, ListFilter, Network, PanelsTopLeft, Settings2 } from "lucide-react";
import type { ListWatches200Item as Watch } from "../../../packages/protocol/client.ts";
import { repositoryName, screens, type Screen } from "./navigation.ts";
import { Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel,
  SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarRail,
  SidebarTrigger, useSidebar } from "./ui/sidebar.tsx";
import { Separator } from "./ui/separator.tsx";

const icons = { findings:ListFilter, changes:ArrowLeftRight, memory:Network, receipts:FileClock,
  usage:Activity, checks:BookOpenCheck, settings:Settings2, repositories:FolderGit2 };
const groups: {label:string; items:Screen[]}[] = [
  {label:"Repository",items:["findings","changes","memory"]},
  {label:"Inspections",items:["checks","receipts","usage"]},
  {label:"Worker",items:["repositories","settings"]},
];
export function WorkspaceShell({ screen, watch, watches, navigate, choose, children }: {
  screen: Screen; watch?: Watch; watches?: Watch[]; navigate: (view: Screen) => void; choose: (repo:string) => void; children:ReactNode;
}) {
  const { open, openMobile, isMobile, setOpenMobile } = useSidebar();
  return <>
    <a className="skip" href="#workspace-content">Skip to content</a>
    <Sidebar collapsible="icon" aria-label="Workspace sidebar">
      <SidebarHeader><div className="workspace-brand"><span className="brand-symbol"><Boxes aria-hidden="true"/></span><strong>Code Crawler</strong></div></SidebarHeader>
      <SidebarContent><nav aria-label="Workspace views">{groups.map(group =>
        <SidebarGroup key={group.label}><SidebarGroupLabel>{group.label}</SidebarGroupLabel>
          <SidebarGroupContent><SidebarMenu>{group.items.map(id => {
            const Icon = icons[id];
            return <SidebarMenuItem key={id}><SidebarMenuButton isActive={id===screen} tooltip={screens[id]}
              aria-current={id===screen?"page":undefined} aria-label={screens[id]} onClick={()=>{
                if (isMobile) setOpenMobile(false);
                navigate(id);
              }}><Icon/><span>{screens[id]}</span></SidebarMenuButton></SidebarMenuItem>;
          })}</SidebarMenu></SidebarGroupContent>
        </SidebarGroup>)}</nav></SidebarContent>
      <SidebarFooter><div className="rail-foot"><PanelsTopLeft/><span>Local workspace</span></div></SidebarFooter>
      <SidebarRail/>
    </Sidebar>
    <SidebarInset className="workspace"><header className="workspace-bar">
      <SidebarTrigger aria-label="Toggle navigation" aria-expanded={isMobile?openMobile:open}/>
      <Separator orientation="vertical" className="bar-divider"/>
      {watches?.length ? <div className="repo-switch"><FolderGit2 aria-hidden="true"/>
        <select aria-label="Repository" title={watch?.source} value={watch?.repo??""} onChange={e=>choose(e.target.value)}>
          {!watch && <option value="">Choose repository</option>}
          {watches.map(w=><option key={w.repo} title={w.source} value={w.repo}>
            {watches.some(other=>other.repo!==w.repo && repositoryName(other.source)===repositoryName(w.source))?w.source:repositoryName(w.source)}
          </option>)}
        </select><ChevronsUpDown aria-hidden="true"/></div> : <span>Workspace</span>}
      <ChevronRight className="crumb-slash"/><span className="crumb-current">{screens[screen]}</span>
      {watch?.branch && <span className="branch-context"><GitBranch/>{watch.branch}</span>}
    </header><div id="workspace-content" tabIndex={-1} className="workspace-content">{children}</div></SidebarInset>
  </>;
}
