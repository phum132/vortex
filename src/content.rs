use crate::{Entry, Progress, Result, STEP_INDEX};
use std::{fs::File, io::Read, path::Path};
use tantivy::{
    Index, IndexReader, TantivyDocument,
    collector::DocSetCollector,
    doc,
    query::QueryParser,
    schema::{Field, STORED, TEXT, Value},
};

pub struct Content {
    index: Index,
    reader: IndexReader,
    field: Field,
    id: Field,
}
const LIMIT: u64 = 512 * 1024;
const TOTAL: u64 = 64 * 1024 * 1024;
fn readable(path: &Path) -> bool {
    matches!(
        path.extension()
            .unwrap_or_default()
            .to_string_lossy()
            .to_ascii_lowercase()
            .as_str(),
        "md" | "txt"
            | "csv"
            | "json"
            | "toml"
            | "xml"
            | "html"
            | "css"
            | "js"
            | "mjs"
            | "rs"
            | "py"
            | "c"
            | "h"
            | "cpp"
            | "java"
            | "ts"
            | "tsx"
            | "jsx"
            | "go"
            | "sql"
            | "yaml"
            | "yml"
            | "log"
            | "ini"
            | "srt"
            | "sh"
            | "rtf"
    )
}
impl Content {
    pub fn build(
        root: &Path,
        files: &[Entry],
        progress: &Progress,
    ) -> Result<(Self, usize, usize)> {
        let mut builder = tantivy::schema::Schema::builder();
        let field = builder.add_text_field("body", TEXT);
        let id = builder.add_u64_field("number", STORED);
        let index = Index::create_in_ram(builder.build());
        let mut writer = index.writer_with_num_threads(1, 20_000_000)?;
        let mut used = 0;
        let mut indexed = 0;
        let mut missed = 0;
        progress.begin(STEP_INDEX, files.len());
        for (i, f) in files.iter().enumerate() {
            progress.check()?;
            progress.tick();
            let path = root.join(&f.path);
            if !readable(&path) || f.size == 0 {
                continue;
            }
            if f.size > LIMIT || used + f.size > TOTAL || !f.unchanged(root) {
                missed += 1;
                continue;
            }
            let mut text = String::new();
            if File::open(&path)
                .and_then(|file| file.take(f.size + 1).read_to_string(&mut text))
                .is_err()
                || text.len() as u64 != f.size
                || text.contains('\0')
            {
                missed += 1;
                continue;
            }
            used += f.size;
            writer.add_document(doc!(field=>text,id=>i as u64))?;
            indexed += 1;
        }
        writer.commit()?;
        let reader = index.reader()?;
        Ok((
            Self {
                index,
                reader,
                field,
                id,
            },
            indexed,
            missed,
        ))
    }
    pub fn find(&self, q: &str) -> Result<Vec<usize>> {
        // Accept literal terms only, never execute the user's query syntax.
        let terms = q
            .split(|c: char| !c.is_alphanumeric())
            .filter(|s| !s.is_empty())
            .take(16)
            .map(|s| format!("\"{s}\""))
            .collect::<Vec<_>>()
            .join(" AND ");
        if terms.is_empty() || terms.len() > 1024 {
            return Ok(vec![]);
        }
        let parser = QueryParser::for_index(&self.index, vec![self.field]);
        let query = parser.parse_query(&terms)?;
        let searcher = self.reader.searcher();
        let matches = searcher.search(&query, &DocSetCollector)?;
        let mut ids = Vec::with_capacity(matches.len());
        for address in matches {
            let d: TantivyDocument = searcher.doc(address)?;
            if let Some(n) = d.get_first(self.id).and_then(|v| v.as_u64()) {
                ids.push(n as usize)
            }
        }
        ids.sort_unstable();
        Ok(ids)
    }
}
