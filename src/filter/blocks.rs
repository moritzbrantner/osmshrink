//! Reads an OSM PBF file block by block, so each pass decodes only the object types it uses.

use std::io::{Error as IoError, ErrorKind, Read};

use osmpbfreader::fileformat::{Blob, BlobHeader};
use osmpbfreader::osmformat::PrimitiveBlock;
use osmpbfreader::{Error, Result, primitive_block_from_blob};
use protobuf::Message;

/// The format's upper bound for a blob header.
const MAX_HEADER_BYTES: u32 = 64 * 1024;

/// Iterates the data blocks of a file. A file that ends inside a block, such as an interrupted
/// download, is an error (`OsmPbfReader` panics on it).
pub(super) struct DataBlocks<'a, R> {
    reader: R,
    buffer: Vec<u8>,
    /// Per data block in file order, whether to decompress and return it; all when absent.
    wanted: Option<&'a [bool]>,
    position: usize,
}

impl<'a, R: Read> DataBlocks<'a, R> {
    pub(super) fn all(reader: R) -> Self {
        Self {
            reader,
            buffer: Vec::new(),
            wanted: None,
            position: 0,
        }
    }

    pub(super) fn only(reader: R, wanted: &'a [bool]) -> Self {
        Self {
            wanted: Some(wanted),
            ..Self::all(reader)
        }
    }

    fn next_block(&mut self) -> Result<Option<PrimitiveBlock>> {
        loop {
            self.fill(4)?;
            if self.buffer.is_empty() {
                return Ok(None);
            }
            let header_size = self.buffer.as_slice().try_into().map_err(|_| truncated())?;
            let header_size = u32::from_be_bytes(header_size);
            if header_size > MAX_HEADER_BYTES {
                return Err(Error::InvalidData);
            }
            let header = BlobHeader::parse_from_bytes(self.fill_exact(header_size.into())?)?;
            let blob_size = u64::try_from(header.datasize()).map_err(|_| Error::InvalidData)?;
            self.fill_exact(blob_size)?;
            if header.type_() != "OSMData" {
                continue;
            }
            let position = self.position;
            self.position += 1;
            if self
                .wanted
                .is_none_or(|wanted| wanted.get(position).copied().unwrap_or(true))
            {
                let blob = Blob::parse_from_bytes(&self.buffer)?;
                return primitive_block_from_blob(&blob).map(Some);
            }
        }
    }

    /// Reads up to `size` bytes into the buffer; fewer only at the end of the file.
    fn fill(&mut self, size: u64) -> Result<()> {
        self.buffer.clear();
        self.reader
            .by_ref()
            .take(size)
            .read_to_end(&mut self.buffer)?;
        Ok(())
    }

    fn fill_exact(&mut self, size: u64) -> Result<&[u8]> {
        self.fill(size)?;
        if (self.buffer.len() as u64) < size {
            return Err(truncated());
        }
        Ok(&self.buffer)
    }
}

impl<R: Read> Iterator for DataBlocks<'_, R> {
    type Item = Result<PrimitiveBlock>;

    /// Callers stop at the first error.
    fn next(&mut self) -> Option<Self::Item> {
        self.next_block().transpose()
    }
}

fn truncated() -> Error {
    Error::Io(IoError::new(
        ErrorKind::UnexpectedEof,
        "the file ends inside a block",
    ))
}
