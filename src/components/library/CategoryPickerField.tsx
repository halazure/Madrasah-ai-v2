import { useId } from "react";
import { FolderPlus } from "lucide-react";
import type { Category } from "../../types";
import { Button } from "../ui/Button";

interface CategoryPickerFieldProps {
  categories: Category[];
  selectedCategoryId: string;
  onSelectedCategoryIdChange: (id: string) => void;
  isCreatingCategory: boolean;
  onIsCreatingCategoryChange: (creating: boolean) => void;
  newCategoryName: string;
  onNewCategoryNameChange: (name: string) => void;
  onQuickCreateCategory: () => void;
}

export function CategoryPickerField({
  categories,
  selectedCategoryId,
  onSelectedCategoryIdChange,
  isCreatingCategory,
  onIsCreatingCategoryChange,
  newCategoryName,
  onNewCategoryNameChange,
  onQuickCreateCategory,
}: CategoryPickerFieldProps) {
  const selectId = useId();

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={selectId} className="text-sm font-medium text-gray-700">
          Kategori <span className="text-xs font-normal text-gray-400">(Opsional)</span>
        </label>
        <button
          type="button"
          onClick={() => onIsCreatingCategoryChange(!isCreatingCategory)}
          className="text-xs font-medium text-gray-600 hover:text-gray-900 inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-1.5 cursor-pointer"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          <span>{isCreatingCategory ? "Pilih dari daftar" : "Kategori baru"}</span>
        </button>
      </div>

      {isCreatingCategory ? (
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={newCategoryName}
            onChange={(e) => onNewCategoryNameChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onQuickCreateCategory();
              }
            }}
            placeholder="Contoh: Filsafat, Sejarah, Ushul Fiqih"
            className="flex h-11 flex-1 min-w-0 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:border-transparent"
          />
          <Button
            type="button"
            variant="outline"
            onClick={onQuickCreateCategory}
            disabled={!newCategoryName.trim()}
            className="min-h-[44px] shrink-0 bg-white"
          >
            Tambah
          </Button>
        </div>
      ) : (
        <select
          id={selectId}
          value={selectedCategoryId}
          onChange={(e) => onSelectedCategoryIdChange(e.target.value)}
          className="flex h-11 w-full rounded-xl border border-gray-200 bg-white px-3 py-1 text-sm text-gray-900 shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:border-transparent"
        >
          <option value="">Tanpa Kategori</option>
          {categories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
