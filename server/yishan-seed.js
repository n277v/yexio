const YISHAN_PRODUCTS = [
  {
    title: "Fear of God Essentials Hoodie – Multicolor",
    category: "Pull",
    price: "$19.03",
    agent: "",
    seller: "Yishan",
    product_url: "https://chinagrails.com/go/source?item=119610",
    image: "https://chinagrails.com/media/items/119610/p3-mvlkcxz1.webp",
    description: "",
    sizes: "XXS, XS, S, M, L, XL",
    colors: "",
    weight_g: 807,
    weight_source: "measured",
    qc_images: [
      "https://chinagrails.com/media/items/119610/hipoqc-0-mw5b44qz-sm.webp",
      "https://chinagrails.com/media/items/119610/hipoqc-1-mw5b44qz-sm.webp",
      "https://chinagrails.com/media/items/119610/hipoqc-2-mw5b44qz-sm.webp",
      "https://chinagrails.com/media/items/119610/hipoqc-3-mw5b44qz-sm.webp",
      "https://chinagrails.com/media/items/119610/hipoqc-0-mw5dt5i9-sm.webp",
      "https://chinagrails.com/media/items/119610/hipoqc-1-mw5dt5i9-sm.webp",
      "https://chinagrails.com/media/items/119610/hipoqc-2-mw5dt5i9-sm.webp",
      "https://chinagrails.com/media/items/119610/hipoqc-3-mw5dt5i9-sm.webp",
      "https://chinagrails.com/media/items/119610/hipoqc-0-mw6f2491-sm.webp",
      "https://chinagrails.com/media/items/119610/hipoqc-1-mw6f2491-sm.webp",
      "https://chinagrails.com/media/items/119610/hipoqc-2-mw6f2491-sm.webp",
      "https://chinagrails.com/media/items/119610/hipoqc-3-mw6f2491-sm.webp"
    ]
  },
  {
    title: "Fear of God Essentials Zip Hoodie – Multicolor",
    category: "Pull",
    price: "$22.77",
    agent: "",
    seller: "Yishan",
    product_url: "https://chinagrails.com/go/source?item=119581",
    image: "https://chinagrails.com/media/items/119581/p0-mvlkc7we.webp",
    description: "",
    sizes: "XXS, XS, S, M, L, XL",
    colors: "",
    weight_g: 800,
    weight_source: "measured",
    qc_images: [
      "https://chinagrails.com/media/items/119581/hipoqc-0-mw53jbyn-sm.webp",
      "https://chinagrails.com/media/items/119581/hipoqc-1-mw53jbyn-sm.webp",
      "https://chinagrails.com/media/items/119581/hipoqc-2-mw53jbyn-sm.webp",
      "https://chinagrails.com/media/items/119581/hipoqc-3-mw53jbyn-sm.webp",
      "https://chinagrails.com/media/items/119581/hipoqc-0-mw5t8y56-sm.webp",
      "https://chinagrails.com/media/items/119581/hipoqc-1-mw5t8y56-sm.webp",
      "https://chinagrails.com/media/items/119581/hipoqc-2-mw5t8y56-sm.webp",
      "https://chinagrails.com/media/items/119581/hipoqc-3-mw5t8y56-sm.webp",
      "https://chinagrails.com/media/items/119581/hipoqc-0-mw5w6mj4-sm.webp",
      "https://chinagrails.com/media/items/119581/hipoqc-1-mw5w6mj4-sm.webp",
      "https://chinagrails.com/media/items/119581/hipoqc-2-mw5w6mj4-sm.webp",
      "https://chinagrails.com/media/items/119581/hipoqc-3-mw5w6mj4-sm.webp"
    ]
  }
];

async function seedYishanProducts({ db, supabase }) {
  let added = 0;
  for (const product of YISHAN_PRODUCTS) {
    try {
      if (supabase) {
        const { data: existing, error: findError } = await supabase
          .from("products").select("id").eq("product_url", product.product_url).limit(1);
        if (findError) throw findError;
        if (existing?.length) {
          const { error } = await supabase.from("products")
            .update({ description: "" }).eq("product_url", product.product_url);
          if (error) throw error;
          continue;
        }
        const { error } = await supabase.from("products").insert(product);
        if (error) throw error;
      } else {
        const existing = db.prepare("SELECT id FROM products WHERE product_url=? LIMIT 1").get(product.product_url);
        if (existing) {
          db.prepare("UPDATE products SET description='' WHERE product_url=?").run(product.product_url);
          continue;
        }
        db.prepare(
          "INSERT INTO products(title,category,price,agent,seller,product_url,image,description,sizes,colors,qc_images,weight_g,weight_source) " +
          "VALUES(@title,@category,@price,@agent,@seller,@product_url,@image,@description,@sizes,@colors,@qc_images,@weight_g,@weight_source)"
        ).run({ ...product, qc_images: JSON.stringify(product.qc_images) });
      }
      added++;
    } catch (error) {
      console.error("YEXIO : impossible d'ajouter l'article Yishan", product.title, error.message);
    }
  }
  if (added) console.log("YEXIO : " + added + " article(s) Yishan ajouté(s) au catalogue.");
}

module.exports = { seedYishanProducts };
