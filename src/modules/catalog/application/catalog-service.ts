import type {
  CreateCategoryInput,
  CreateProductInput,
  ProductScope,
  UpdateCategoryInput,
  UpdateProductInput,
} from "@/modules/catalog/application/catalog.dto";
import type { CatalogRepository, Category, CategoryWithCount, Product } from "@/modules/catalog/application/ports";
import { bumpsVersion, changedFields, type ProductFields } from "@/modules/catalog/domain/product";
import type { DbExecutor, Tx } from "@/shared/db/client";
import type { UnitOfWork } from "@/shared/db/uow";
import { ConflictError, NotFoundError, UnprocessableError, ValidationError } from "@/shared/errors";
import { checkImageFile } from "@/shared/images/image-file";
import type { ImageStorage } from "@/shared/images/image-storage";
import { slugify } from "@/shared/text";

export type CatalogServiceDeps = {
  db: DbExecutor;
  uow: UnitOfWork;
  /** Repository over the database (reads) or a transaction (writes). */
  repository: (executor: DbExecutor) => CatalogRepository;
  images: ImageStorage;
  /** Unique id for upload pathnames; injectable for tests. */
  newId?: () => string;
};

/**
 * Catalogue use cases (M1). Every write runs in one unit of work, and the
 * checks it depends on (existence, duplicates, version) are read inside that
 * same transaction, so they cannot go stale before the write.
 */
export class CatalogService {
  constructor(private readonly deps: CatalogServiceDeps) {}

  private get reader(): CatalogRepository {
    return this.deps.repository(this.deps.db);
  }

  /** Runs `fn` in a write transaction with a repository bound to it. */
  private write<T>(fn: (repo: CatalogRepository) => Promise<T>): Promise<T> {
    return this.deps.uow.write((tx: Tx) => fn(this.deps.repository(tx)));
  }

  listCategories(): Promise<CategoryWithCount[]> {
    return this.reader.listCategories();
  }

  /** Products for the POS (`sellable`) or for administration (`all`). Always read fresh. */
  listProducts(scope: ProductScope): Promise<Product[]> {
    return this.reader.listProducts({ sellableOnly: scope === "sellable" });
  }

  /** One product; NotFoundError if it does not exist. */
  async getProduct(id: number): Promise<Product> {
    const product = await this.reader.findProduct(id);
    if (!product) throw productNotFound();
    return product;
  }

  async createCategory(input: CreateCategoryInput): Promise<Category> {
    const slug = slugify(input.name);
    if (!slug) throw new ValidationError([{ path: "name", message: "El nombre necesita letras o números." }]);
    return this.write(async (repo) => {
      if (await repo.findCategoryClash(input.name, slug)) throw categoryTaken();
      const data = { name: input.name, slug, active: input.active ?? true, sortOrder: input.sortOrder ?? 0 };
      return { id: await repo.insertCategory(data), ...data };
    });
  }

  /** Renames, reorders or (de)activates a category. The slug stays, so public links keep working. */
  async updateCategory(id: number, input: UpdateCategoryInput): Promise<Category> {
    return this.write(async (repo) => {
      const current = await repo.findCategory(id);
      if (!current) throw new NotFoundError("La categoría no existe.");
      if (input.name !== undefined && (await repo.findCategoryClash(input.name, null, id))) throw categoryTaken();
      await repo.updateCategory(id, input);
      return { ...current, ...input };
    });
  }

  async createProduct(input: CreateProductInput): Promise<Product> {
    const fields: ProductFields = {
      name: input.name,
      description: input.description ?? null,
      categoryId: input.categoryId,
      priceCents: input.priceCents,
      imageUrl: input.imageUrl ?? null,
      active: input.active ?? true,
    };
    this.assertOwnImage(fields.imageUrl);
    return this.write(async (repo) => {
      await this.assertCategoryExists(repo, fields.categoryId);
      if (await repo.findProductClash(fields.categoryId, fields.name)) throw productTaken();
      const id = await repo.insertProduct(fields);
      return (await repo.findProduct(id))!;
    });
  }

  /**
   * Edits a product, deactivation included (there is no physical delete:
   * sales keep referencing it). Fails with PRODUCT_CHANGED if it moved past
   * `expectedVersion`. A request that changes nothing writes nothing.
   */
  async updateProduct(id: number, input: UpdateProductInput): Promise<Product> {
    const { expectedVersion, ...patch } = input;
    return this.write(async (repo) => {
      const current = await repo.findProduct(id);
      if (!current) throw productNotFound();
      if (current.version !== expectedVersion) throw productChanged();

      const changes = changedFields(current, patch);
      if (Object.keys(changes).length === 0) return current;
      if (changes.imageUrl !== undefined) this.assertOwnImage(changes.imageUrl);
      if (changes.categoryId !== undefined) await this.assertCategoryExists(repo, changes.categoryId);
      if (changes.name !== undefined || changes.categoryId !== undefined) {
        const clash = await repo.findProductClash(changes.categoryId ?? current.categoryId, changes.name ?? current.name, id);
        if (clash) throw productTaken();
      }

      const updated = await repo.updateProduct(id, expectedVersion, changes, bumpsVersion(changes));
      if (updated !== 1) throw productChanged();
      return (await repo.findProduct(id))!;
    });
  }

  /**
   * Validates an uploaded image by its bytes and stores it under a fresh name.
   * Nothing touches the database: the URL is saved when the product is.
   */
  async uploadImage(data: Uint8Array): Promise<{ url: string }> {
    const check = checkImageFile(data);
    if (!check.ok) throw new UnprocessableError(check.code, check.message);
    const id = (this.deps.newId ?? (() => crypto.randomUUID()))();
    return this.deps.images.put({ pathname: `catalog/uploads/${id}.${check.extension}`, data, contentType: check.contentType });
  }

  /** Only URLs of our own image storage may be saved (R6, R7: no third-party hosts). */
  private assertOwnImage(url: string | null): void {
    if (url !== null && !this.deps.images.owns(url)) {
      throw new ValidationError([{ path: "imageUrl", message: "La imagen debe subirse desde el panel." }]);
    }
  }

  private async assertCategoryExists(repo: CatalogRepository, categoryId: number): Promise<void> {
    if (!(await repo.findCategory(categoryId))) {
      throw new UnprocessableError("CATEGORY_NOT_FOUND", "La categoría elegida no existe.");
    }
  }
}

const productNotFound = () => new NotFoundError("El producto no existe.");
const productChanged = () =>
  new ConflictError("PRODUCT_CHANGED", "Otra persona modificó este producto. Recarga la página y vuelve a intentarlo.");
const productTaken = () => new ConflictError("PRODUCT_NAME_TAKEN", "Ya existe un producto con ese nombre en la categoría.");
const categoryTaken = () => new ConflictError("CATEGORY_NAME_TAKEN", "Ya existe una categoría con ese nombre.");
