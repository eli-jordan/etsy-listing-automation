import "../../../src/phone/index.css";
import { ListingsPhoneScreen } from "./_listings";

export const meta = {
  title: "Listings · kind filter · phone · v5",
  viewport: "mobile",
  description: "Listings on a phone filtered to custom designs: a Kind switch above the status chips, Custom tag and open orders on each row.",
};

export default function ListingsPhone() {
  return <ListingsPhoneScreen initialKind="custom" />;
}
