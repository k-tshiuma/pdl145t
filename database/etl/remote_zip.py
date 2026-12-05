"""Read members of a large remote ZIP with HTTP range requests, without downloading it all.

Used for OCHA's COD-AB archive (hundreds of MB) when only one layer is needed.
"""
import io
import zipfile

import httpx

BLOCK = 1 << 20  # fetch 1 MiB at a time


class RemoteFile(io.RawIOBase):
    """A read-only, seekable file backed by HTTP range requests on `url`."""

    def __init__(self, url):
        self.client = httpx.Client(follow_redirects=True, timeout=120, headers={"User-Agent": "Mozilla/5.0"})
        self.source, self.pos, self.cache, self.fetched = url, 0, {}, 0
        self._resolve()

    def _resolve(self):
        """A one-byte GET: follows the redirect to a download URL signed for GET (a HEAD
        request would get one signed for HEAD only) and gives the size in Content-Range.
        The signed URL expires after a few minutes, so this is redone when it does."""
        probe = self.client.get(self.source, headers={"Range": "bytes=0-0"})
        if probe.status_code != 206:
            raise RuntimeError(f"{self.source} does not support range requests (HTTP {probe.status_code})")
        self.url, self.size = str(probe.url), int(probe.headers["content-range"].split("/")[1])

    def readable(self):
        return True

    def seekable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, offset, whence=io.SEEK_SET):
        self.pos = {io.SEEK_SET: offset, io.SEEK_CUR: self.pos + offset, io.SEEK_END: self.size + offset}[whence]
        return self.pos

    def _block(self, index):
        if index not in self.cache:
            start = index * BLOCK
            end = min(start + BLOCK, self.size) - 1
            r = self.client.get(self.url, headers={"Range": f"bytes={start}-{end}"})
            if r.status_code == 403:  # signed URL expired
                self._resolve()
                r = self.client.get(self.url, headers={"Range": f"bytes={start}-{end}"})
            r.raise_for_status()
            self.cache[index] = r.content
            self.fetched += len(r.content)
            if len(self.cache) > 64:  # keep memory bounded
                self.cache.pop(next(iter(self.cache)))
        return self.cache[index]

    def readinto(self, buffer):
        if self.pos >= self.size:
            return 0
        index, offset = divmod(self.pos, BLOCK)
        chunk = self._block(index)[offset:offset + len(buffer)]
        buffer[:len(chunk)] = chunk
        self.pos += len(chunk)
        return len(chunk)


def open_remote_zip(url):
    remote = RemoteFile(url)
    return zipfile.ZipFile(io.BufferedReader(remote, buffer_size=BLOCK)), remote
