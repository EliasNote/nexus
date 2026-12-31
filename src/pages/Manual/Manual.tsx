import { dashboardRoute } from "@/App";
import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import { getHeadings } from "@/utils/utils";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { NexusLogo } from "@/components/NexusLogo";
import ManualContentEn from "./manual.en.mdx";
import manualEnglishRaw from "./manual.en.mdx?raw";
import ManualContentPt from "./manual.mdx";
import manualPortugueseRaw from "./manual.mdx?raw";

const Manual = () => {
  const { i18n } = useTranslation();
  const isEnglish = i18n.resolvedLanguage?.startsWith("en") ?? false;
  const ManualContent = isEnglish ? ManualContentEn : ManualContentPt;
  const manualRaw = isEnglish ? manualEnglishRaw : manualPortugueseRaw;
  const [selected, setSelected] = useState(0);
  const contentRef = useRef<HTMLDivElement>(null);
  const titles = getHeadings(manualRaw);
  const navigate = useNavigate();

  const scrollToHeading = (index: number) => {
    const container = contentRef.current;
    const heading = container?.querySelectorAll<HTMLElement>('h1')[index];

    if (!container || !heading) return;

    const top =
      heading.getBoundingClientRect().top -
      container.getBoundingClientRect().top +
      container.scrollTop;

    container.scrollTo({ top, behavior: 'smooth' });
    setSelected(index);
  };

  const handleContentScroll = () => {
    const container = contentRef.current;
    if (!container) return;

    const headings = container.querySelectorAll<HTMLElement>('h1');
    const containerTop = container.getBoundingClientRect().top;

    let activeIndex = 0;

    headings.forEach((heading, index) => {
      if (
        heading.getBoundingClientRect().top <=
        containerTop
      ) {
        activeIndex = index;
      }
    })

    setSelected(activeIndex);
  }

  return (
    <main className="flex flex-col bg-canvas max-h-full h-full w-full">
      <div className="flex flex-row w-full gap-2 items-center justify-start h-[60px] px-[100px] border-b border-line py-4">
        <motion.button
          className="text-primary h-fit cursor-pointer px-3"
          onClick={() => navigate(dashboardRoute)}
          whileHover={{ x:-3 }}
          whileTap={{ scale: 0.9 }}
        >
          <ArrowLeft size={24} />
        </motion.button>
        <button className="flex items-center gap-[10px] justify-center h-fit cursor-pointer" onClick={() => navigate(dashboardRoute)}>
          <NexusLogo className="w-[40px] shrink-0 text-primary" />
          <h1 className="text-primary font-bold text-[22px]">Nexus</h1>
        </button>
      </div>

      <div className="flex px-[100px] flex-1 min-h-0">
        <div className="flex flex-col border-r border-line py-[20px] overflow-y-auto">
          {titles.map((x, index) => {
            return <button key={index} className={`shrink-0 cursor-pointer text-start w-[270px] h-[40px] px-5 border-l-3 border-transparent  ${index === selected ? 'bg-surface-raised text-primary border-l-brand' : 'text-muted hover:bg-surface/70'}`} onClick={() => scrollToHeading(index)}>{x.text}</button>
          })}
        </div>
        <div ref={contentRef} onScroll={handleContentScroll} className="markdown-content text-primary flex-1 h-full p-[50px] pt-[20px] overflow-y-auto">
          <ManualContent />
        </div>
      </div>

    </main>
  );
};

export default Manual;
