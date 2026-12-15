/**
 * The warehouse product list, taken from the shops' order form ("Order Form Template – Local", Caraway's copy,
 * Dec 14, 2026; decided by Dustin, Dec 15, 2026). Migration 0017 loads it into the live database once; after that
 * admins keep it in Crew (Orders → Products). The seed uses it for sample data. Units are a best reading of the
 * form; admins can correct them.
 */
export const PRODUCT_LIST: { category: string; unit: string; names: string[] }[] = [
  {
    category: '14 oz bags',
    unit: '14 oz bag',
    names: ['Blackberry Cobbler', 'Blueberry Cinnamon', 'Cali Espresso', 'Colombian', 'Costa Rican', 'Decaf Espresso (dark Colombian)', 'Dark Ethiopian', 'Dark French', 'Decaf Colombian', 'French Vanilla', 'Guatemalan', 'Hazelnut', 'Jamaican Me Crazy', 'Kenyan', 'Light Ethiopian', 'Nicaraguan', 'Peru', 'Southern Pecan', 'Sumatra', 'Tanzanian'],
  },
  { category: '14 oz bags', unit: '16 oz bag', names: ['Chocolate Covered Beans'] },
  { category: '5 lb bags', unit: '5 lb bag', names: ['Light Espresso (Cali)', 'Colombian', 'Decaf Espresso', 'Dark French'] },
  { category: '10 lb bags', unit: '10 lb bag', names: ['Espresso (dark French)'] },
  { category: 'Teas & matcha', unit: 'each', names: ['Yerba Mate', 'Decaf Green Tea', 'Green Tea', 'Earl Greyer', 'British Breakfast', 'Vanilla Almond', 'Blackberry Sage', 'Ginger Peach'] },
  { category: 'Teas & matcha', unit: 'box', names: ['Iced Tea'] },
  { category: 'Teas & matcha', unit: '1 lb bag', names: ['Matcha'] },
  { category: 'Food', unit: 'each', names: ['Cheddar Bagels', 'Cinnamon Raisin Bagels', 'Everything Bagels', 'Plain Bagels'] },
  { category: 'Other items', unit: '~3 gal', names: ['Cold Brew'] },
  { category: 'Other items', unit: 'case', names: ['Protein Drinks'] },
  { category: 'Other items', unit: 'each', names: ['Gift Cards', 'Gift Card Sleeves', 'Coffee Bag Punch Cards', 'Food Menus', 'Shaddy Pop Menus', 'Drink Menus', 'Lotus Pump (1 oz)'] },
  { category: 'Soda', unit: 'each', names: ['Coke', 'Dr Pepper', 'Sprite', 'Root Beer', 'Diet Coke', 'Diet Dr Pepper', 'Sprite Zero'] },
  // The form's "Delete later as SGC takes over" section: still ordered from the warehouse for now. Retire each one in
  // Orders → Products when SGC takes it over.
  { category: 'Until SGC takes over', unit: 'each', names: ['Large Sipper Lids'] },
  { category: 'Until SGC takes over', unit: 'case', names: ['Caramel Syrup', 'Vanilla Syrup'] },
  { category: 'Until SGC takes over', unit: 'case (6 cartons)', names: ['K-Cups'] },
]

export const PRODUCTS = PRODUCT_LIST.flatMap((g) => g.names.map((name) => ({ name, unit: g.unit, category: g.category }))).map((p, i) => ({ ...p, sortOrder: i }))
