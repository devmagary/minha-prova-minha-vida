use std::collections::HashMap;
use std::sync::{Arc, OnceLock};

use chrono::Datelike;
use typst::diag::{FileError, FileResult};
use typst::foundations::{Bytes, Datetime};
use typst::syntax::{FileId, Source, VirtualPath};
use typst::text::{Font, FontBook};
use typst::utils::LazyHash;
use typst::{Library, World};
use typst_kit::fonts::{FontSearcher, FontSlot};

pub struct FontLibrary {
    pub library: LazyHash<Library>,
    pub book: LazyHash<FontBook>,
    pub fonts: Vec<FontSlot>,
}

static GLOBAL_FONTS: OnceLock<Arc<FontLibrary>> = OnceLock::new();

impl FontLibrary {
    pub fn global() -> Arc<Self> {
        GLOBAL_FONTS
            .get_or_init(|| {
                let searched = FontSearcher::new()
                    .include_system_fonts(true)
                    .include_embedded_fonts(true)
                    .search();
                Arc::new(Self {
                    library: LazyHash::new(Library::builder().build()),
                    book: LazyHash::new(searched.book),
                    fonts: searched.fonts,
                })
            })
            .clone()
    }
}

pub struct InMemoryTypstWorld {
    fonts: Arc<FontLibrary>,
    main_id: FileId,
    main_source: Source,
    files: HashMap<String, Bytes>,
    now_date: Datetime,
}

impl InMemoryTypstWorld {
    pub fn new(
        fonts: Arc<FontLibrary>,
        main_markup: String,
        assets: HashMap<String, Vec<u8>>,
    ) -> Self {
        let main_id = FileId::new(None, VirtualPath::new("main.typ"));
        let main_source = Source::new(main_id, main_markup);

        let mut files = HashMap::with_capacity(assets.len() * 2);
        for (name, bytes) in assets {
            let b = Bytes::new(bytes);
            let normalized = name.trim_start_matches('/').to_string();
            files.insert(normalized.clone(), b.clone());
            files.insert(format!("/{normalized}"), b);
        }

        let today = chrono::Local::now().date_naive();
        let now_date = Datetime::from_ymd(
            today.year(),
            today.month() as u8,
            today.day() as u8,
        )
        .unwrap_or_else(|| Datetime::from_ymd(2026, 1, 1).unwrap());

        Self {
            fonts,
            main_id,
            main_source,
            files,
            now_date,
        }
    }
}

impl World for InMemoryTypstWorld {
    fn library(&self) -> &LazyHash<Library> {
        &self.fonts.library
    }

    fn book(&self) -> &LazyHash<FontBook> {
        &self.fonts.book
    }

    fn main(&self) -> FileId {
        self.main_id
    }

    fn source(&self, id: FileId) -> FileResult<Source> {
        if id == self.main_id {
            return Ok(self.main_source.clone());
        }
        Err(FileError::NotFound(id.vpath().as_rootless_path().into()))
    }

    fn file(&self, id: FileId) -> FileResult<Bytes> {
        let raw_path = id.vpath().as_rooted_path().to_string_lossy().replace('\\', "/");
        if let Some(bytes) = self.files.get(&raw_path) {
            return Ok(bytes.clone());
        }
        let rootless = id
            .vpath()
            .as_rootless_path()
            .to_string_lossy()
            .replace('\\', "/");
        if let Some(bytes) = self.files.get(&rootless) {
            return Ok(bytes.clone());
        }
        Err(FileError::NotFound(id.vpath().as_rootless_path().into()))
    }

    fn font(&self, index: usize) -> Option<Font> {
        self.fonts.fonts.get(index)?.get()
    }

    fn today(&self, offset: Option<i64>) -> Option<Datetime> {
        let _ = offset;
        Some(self.now_date)
    }
}
