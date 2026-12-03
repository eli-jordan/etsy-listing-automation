import { ListingsScreen } from "./_listings";

export const meta = {
  title: "Listings · kind filter · v4",
  viewport: "laptop",
  description:
    "The Listings page with a Kind filter (stock or custom designs), a Custom tag, each custom listing's open orders, and New listing choosing the kind.",
};

export default function Listings() {
  return <ListingsScreen initialKind="all" />;
}
