# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk

NUCI_APP_ID:=rustdesk-server
NUCI_APP_TITLE:=NuCI app: RustDesk Server (hbbs/hbbr)
PKG_VERSION:=0.6.0
PKG_RELEASE:=1

include ../nuci-app.mk

define Package/$(PKG_NAME)/conffiles
/etc/config/rustdesk-server
endef

$(eval $(call BuildPackage,$(PKG_NAME)))
