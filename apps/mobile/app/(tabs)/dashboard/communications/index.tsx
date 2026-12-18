/**
 * Centro Comunicazioni della Società (DAS-REV-36 §12, §19; screen 03).
 *
 * Nello Stack della tab Dashboard: bottom navigation visibile con Dashboard
 * selezionata e chrome della Società corrente.
 */
import { SocietyCommunicationsCenterScreen } from "../../../../src/features/communications/manage/SocietyCommunicationsCenterScreen";

export default function DashboardCommunicationsRoute() {
  return <SocietyCommunicationsCenterScreen />;
}
