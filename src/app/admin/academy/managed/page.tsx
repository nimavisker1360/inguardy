import { AcademyVideos } from "@/components/academy/AcademyVideos";
import { EnglishLanguageScope } from "@/lib/language-context";

export default function ManagedAcademyPage() {
  return (
    <EnglishLanguageScope>
      <AcademyVideos />
    </EnglishLanguageScope>
  );
}
